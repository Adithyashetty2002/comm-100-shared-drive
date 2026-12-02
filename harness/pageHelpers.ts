import fs from "node:fs";
import path from "node:path";
import type { BrowserContext, Frame, Page, Request, Response } from "playwright-core";
import {
  DOM_MASK_SCRIPT,
  DOM_UNMASK_SCRIPT,
  redactHeaders,
  redactString,
  redactUnknown,
  type RedactionContext
} from "./redaction.js";
import type {
  HttpBoundaryEvidence,
  StateChangeRecord,
  VisibleControlSnapshot
} from "./schema.js";

export interface NetworkTracker {
  attach: (page: Page) => void;
  startStep: () => void;
  drainStepEvidence: (ctx: RedactionContext) => {
    httpEvidence: HttpBoundaryEvidence[];
    rawErrors: string[];
    throttledCount: number;
  };
}

export function createNetworkTracker(): NetworkTracker {
  const reqStart = new Map<Request, number>();
  let stepHttp: Array<{
    method: string;
    url: string;
    status: number | null;
    durationMs: number | null;
    requestHeaders: Record<string, string>;
    responseHeaders: Record<string, string>;
    requestBody: unknown;
    responseBody: unknown;
  }> = [];
  let stepErrors: string[] = [];
  let throttledCount = 0;
  let stepFavicon404 = false;

  return {
    attach(page: Page) {
      page.on("request", (req) => {
        reqStart.set(req, Date.now());
      });

      page.on("response", async (res: Response) => {
        const req = res.request();
        const url = res.url();
        const status = res.status();
        if (url.endsWith("/favicon.ico") && status === 404) {
          stepFavicon404 = true;
          return;
        }
        // Only capture same-origin / target API & page traffic (ignore external third-party assets)
        if (!url.includes("/api/") && !url.includes("/form/") && !url.includes("/dashboard")) {
          return;
        }
        const started = reqStart.get(req);
        const durationMs = started !== undefined ? Date.now() - started : null;
        if (status === 429 || status === 503) throttledCount += 1;

        let reqBody: unknown = null;
        const postData = req.postData();
        if (postData) {
          try {
            reqBody = JSON.parse(postData);
          } catch {
            reqBody = postData;
          }
        }

        let respBody: unknown = null;
        try {
          const ct = res.headers()["content-type"] || "";
          if (ct.includes("application/json")) {
            const parsed = await res.json();
            if (Array.isArray(parsed) && parsed.length > 5) {
              respBody = { _summaryArrayLength: parsed.length, sampleFirst: parsed[0] };
            } else {
              respBody = parsed;
            }
          } else if (ct.includes("text/html")) {
            respBody = "[HTML Document]";
          } else {
            const txt = await res.text();
            respBody = txt.slice(0, 1024);
          }
        } catch {
          respBody = null;
        }

        stepHttp.push({
          method: req.method(),
          url,
          status,
          durationMs,
          requestHeaders: req.headers(),
          responseHeaders: res.headers(),
          requestBody: reqBody,
          responseBody: respBody
        });
      });

      page.on("pageerror", (err) => {
        stepErrors.push(`pageerror: ${err.message}`);
      });

      page.on("console", (msg) => {
        if (msg.type() === "error") {
          const text = msg.text();
          const locUrl = msg.location()?.url || "";
          if (text.includes("botJavaScriptSDK.js") || locUrl.includes("botJavaScriptSDK.js")) return;
          if (text.includes("Missing timezone:")) return;
          if (locUrl.endsWith("/favicon.ico") || (stepFavicon404 && text.includes("status of 404"))) {
            stepFavicon404 = false;
            return;
          }
          stepErrors.push(`console.error: ${text}${locUrl ? ` (${locUrl})` : ""}`);
        }
      });
    },

    startStep() {
      stepHttp = [];
      stepErrors = [];
      throttledCount = 0;
      stepFavicon404 = false;
    },

    drainStepEvidence(ctx: RedactionContext) {
      const httpEvidence: HttpBoundaryEvidence[] = stepHttp.map((entry) => ({
        method: entry.method,
        url: redactString(entry.url, ctx),
        status: entry.status,
        durationMs: entry.durationMs,
        requestHeaders: redactHeaders(entry.requestHeaders, ctx),
        responseHeaders: redactHeaders(entry.responseHeaders, ctx),
        requestBody: redactUnknown(entry.requestBody, ctx),
        responseBody: redactUnknown(entry.responseBody, ctx),
        boundary: "browser_network"
      }));
      const rawErrors = stepErrors.map((e) => redactString(e, ctx));
      const throttled = throttledCount;
      stepHttp = [];
      stepErrors = [];
      throttledCount = 0;
      return { httpEvidence, rawErrors, throttledCount: throttled };
    }
  };
}

export async function captureMaskedScreenshot(
  page: Page,
  screenshotFilePath: string,
  ctx: RedactionContext,
  frame?: Frame | null
): Promise<string> {
  fs.mkdirSync(path.dirname(screenshotFilePath), { recursive: true });
  try {
    if (frame) {
      await frame.evaluate(DOM_MASK_SCRIPT).catch(() => 0);
    }
    await page.evaluate(DOM_MASK_SCRIPT).catch(() => 0);
    await page.screenshot({ path: screenshotFilePath, fullPage: false });
    ctx.applied.add("screenshot_dom_mask");
  } finally {
    if (frame) {
      await frame.evaluate(DOM_UNMASK_SCRIPT).catch(() => {});
    }
    await page.evaluate(DOM_UNMASK_SCRIPT).catch(() => {});
  }
  return screenshotFilePath;
}

export async function openEmbeddedCustomForm(
  page: Page,
  targetUrl: string,
  chatId: string,
  timeoutMs: number
): Promise<{ frame: Frame; handshakeAcked: boolean }> {
  const formUrl = `${targetUrl.replace(/\/$/, "")}/form/request?chatId=${encodeURIComponent(chatId)}`;
  const hostHtml = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>Comm100 Postmate Test Host</title></head>
<body style="margin:0;padding:12px;background:#f1f5f9;">
  <div id="hostStatus">Initializing Comm100 form frame...</div>
  <iframe id="comm100-form-frame" src="${formUrl}" style="width:460px;height:680px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;"></iframe>
  <script>
    window.__postmateEvents = [];
    window.__handshakeAcked = false;
    window.addEventListener("message", function(event) {
      var d = event.data;
      if (d && d.postmate === "handshake-reply") {
        window.__handshakeAcked = true;
        document.getElementById("hostStatus").textContent = "Postmate handshake ready";
      }
      if (d && d.postmate === "emit") {
        window.__postmateEvents.push(d.value);
      }
    });
    var frameEl = document.getElementById("comm100-form-frame");
    function sendHandshake() {
      if (window.__handshakeAcked || !frameEl.contentWindow) return;
      frameEl.contentWindow.postMessage({ postmate: "handshake", type: "application/x-postmate-v1+json" }, "*");
    }
    frameEl.addEventListener("load", function() {
      sendHandshake();
      var timer = setInterval(function() {
        if (window.__handshakeAcked) { clearInterval(timer); return; }
        sendHandshake();
      }, 100);
      setTimeout(function() { clearInterval(timer); }, 3000);
    });
  </script>
</body>
</html>`;

  await page.setContent(hostHtml, { waitUntil: "domcontentloaded", timeout: timeoutMs });
  const frameEl = page.locator("#comm100-form-frame");
  await frameEl.waitFor({ state: "attached", timeout: timeoutMs });

  const frame = await page
    .frame({ url: /\/form\/request/ })
    ?? (await (async () => {
      await page.waitForFunction(() => Boolean(document.querySelector("#comm100-form-frame")), { timeout: timeoutMs });
      const handle = await frameEl.elementHandle();
      const cf = await handle?.contentFrame();
      if (!cf) throw new Error("Failed to acquire /form/request iframe");
      return cf;
    })());

  await frame.waitForSelector("#requesterEmail", { state: "visible", timeout: timeoutMs });
  await page.waitForFunction(() => (window as any).__handshakeAcked === true, { timeout: Math.min(timeoutMs, 4000) }).catch(() => {});
  const handshakeAcked = await page.evaluate(() => Boolean((window as any).__handshakeAcked));
  return { frame, handshakeAcked };
}

export async function snapshotFormControls(frame: Frame): Promise<VisibleControlSnapshot[]> {
  return frame.evaluate(() => {
    const selectors = [
      { sel: "#requesterEmail", role: "textbox" },
      { sel: "#drive", role: "combobox" },
      { sel: "#folderSelect", role: "combobox" },
      { sel: "#folderManual", role: "textbox" },
      { sel: "#oDriveAlert", role: "alert" },
      { sel: "#operation", role: "combobox" },
      { sel: "#symptom", role: "combobox" },
      { sel: "#description", role: "textbox" },
      { sel: "#submitBtn", role: "button" }
    ];
    return selectors.map(({ sel, role }) => {
      const el = document.querySelector(sel) as HTMLElement | HTMLInputElement | HTMLSelectElement | HTMLButtonElement | null;
      if (!el) {
        return { selector: sel, role, text: "", enabled: false, visible: false };
      }
      const style = window.getComputedStyle(el);
      const visible = style.display !== "none" && style.visibility !== "hidden" && el.offsetParent !== null;
      const val = "value" in el && typeof el.value === "string" && el.value ? el.value : (el.textContent || "").trim();
      const enabled = "disabled" in el ? !el.disabled : true;
      return {
        selector: sel,
        role,
        text: val.slice(0, 160),
        enabled,
        visible
      };
    });
  });
}

export async function lookupEmailInForm(
  page: Page,
  frame: Frame,
  email: string,
  timeoutMs: number
): Promise<{
  badgeBefore: string;
  badgeAfter: string;
  drives: string[];
  folders: string[];
  stateChanges: StateChangeRecord[];
}> {
  const badgeBefore = (await frame.locator("#userBadge").textContent()) || "";
  const catalogPromise = page.waitForResponse(
    (res) => res.url().includes("/api/catalog") && res.request().method() === "GET",
    { timeout: timeoutMs }
  );
  await frame.locator("#requesterEmail").fill(email, { timeout: timeoutMs });
  // Blur immediately so 'change' fires now rather than mid-step when focusing #drive,
  // and wait past the 400ms input debounce so drive/folder selects are not reset later.
  await frame.locator("#requesterEmail").press("Tab", { timeout: timeoutMs });
  await catalogPromise;
  await frame.waitForTimeout(450);

  await frame.waitForFunction(
    (prev) => {
      const badge = document.getElementById("userBadge")?.textContent || "";
      const driveOpts = document.querySelectorAll("#drive option").length;
      return badge !== prev && !badge.includes("Looking up") && driveOpts > 0;
    },
    badgeBefore,
    { timeout: timeoutMs }
  );

  const badgeAfter = ((await frame.locator("#userBadge").textContent()) || "").trim();
  const drives = await frame.locator("#drive option").allTextContents();
  const folders = await frame.locator("#folderSelect option").allTextContents();

  return {
    badgeBefore: badgeBefore.trim(),
    badgeAfter,
    drives,
    folders,
    stateChanges: [
      { target: "#userBadge", before: badgeBefore.trim(), after: badgeAfter },
      { target: "#drive.options", before: "0", after: String(drives.length) }
    ]
  };
}

export async function selectDriveAndFillForm(
  frame: Frame,
  opts: {
    drive: string;
    folder: string;
    customFolder?: string;
    operation: string;
    symptom: string;
    description: string;
  },
  timeoutMs: number
): Promise<{ oDriveAlertVisible: boolean; folderManualVisible: boolean }> {
  await frame.locator("#drive").selectOption({ label: opts.drive }, { timeout: timeoutMs }).catch(async () => {
    await frame.locator("#drive").selectOption(opts.drive, { timeout: timeoutMs });
  });
  await frame.waitForTimeout(50);

  await frame.locator("#folderSelect").selectOption({ label: opts.folder }, { timeout: timeoutMs }).catch(async () => {
    await frame.locator("#folderSelect").selectOption(opts.folder, { timeout: timeoutMs });
  });
  await frame.waitForTimeout(50);

  const folderManualVisible = await frame.locator("#folderManual").isVisible();
  if (folderManualVisible && opts.customFolder) {
    await frame.locator("#folderManual").fill(opts.customFolder, { timeout: timeoutMs });
  }

  await frame.locator("#operation").selectOption(opts.operation, { timeout: timeoutMs });
  await frame.locator("#symptom").selectOption(opts.symptom, { timeout: timeoutMs });
  await frame.locator("#description").fill(opts.description, { timeout: timeoutMs });

  const oDriveAlertVisible = await frame.locator("#oDriveAlert").isVisible();
  return { oDriveAlertVisible, folderManualVisible };
}

export async function submitFormAndCapturePostmate(
  page: Page,
  frame: Frame,
  timeoutMs: number
): Promise<{
  btnBefore: string;
  btnAfter: string;
  btnDisabledAfter: boolean;
  postmateEvents: Array<{ name: string; data: unknown }>;
}> {
  const btnBefore = ((await frame.locator("#submitBtn").textContent()) || "").trim();
  const submitLogPromise = page.waitForResponse(
    (res) => res.url().includes("/api/form-submit-log") && res.request().method() === "POST",
    { timeout: timeoutMs }
  );
  await frame.locator("#submitBtn").click();
  await submitLogPromise;

  await page.waitForFunction(
    () => {
      const evts = (window as any).__postmateEvents || [];
      return evts.some((e: any) => e && e.name === "bot.sendForm.close");
    },
    { timeout: timeoutMs }
  );

  const btnAfter = ((await frame.locator("#submitBtn").textContent()) || "").trim();
  const btnDisabledAfter = await frame.locator("#submitBtn").isDisabled();
  const postmateEvents = await page.evaluate(() => (window as any).__postmateEvents || []);

  return { btnBefore, btnAfter, btnDisabledAfter, postmateEvents };
}

export async function openDashboardForChat(
  page: Page,
  targetUrl: string,
  chatId: string,
  navFilter: string,
  timeoutMs: number
): Promise<{
  title: string;
  verdictBadge: string;
  aiSummary: string;
  navCountText: string;
  p2CountText: string;
}> {
  const logsReady = page
    .waitForResponse((res) => res.url().includes("/api/webhook-logs") && res.status() === 200, { timeout: timeoutMs })
    .catch(() => null);
  await page.goto(`${targetUrl.replace(/\/$/, "")}/dashboard`, {
    waitUntil: "domcontentloaded",
    timeout: timeoutMs
  });
  await logsReady;
  await page.waitForSelector("#panel1", { state: "visible", timeout: timeoutMs });

  if (navFilter && navFilter !== "ALL") {
    const navBtn = page.locator(`#panel1 button[data-nav="${navFilter}"]`);
    await navBtn.click();
  }

  await page.locator("#panelSearch").fill(chatId);
  await page.waitForFunction(
    () => {
      const empty = document.getElementById("p3Empty");
      const content = document.getElementById("p3Content");
      return empty && content && content.style.display === "flex";
    },
    { timeout: timeoutMs }
  );

  const title = ((await page.locator("#p3Title").textContent()) || "").trim();
  const verdictBadge = ((await page.locator("#p3VerdictBadge").textContent()) || "").trim();
  const aiSummary = ((await page.locator(".ai-summary-box").first().textContent()) || "").trim();
  const navCountText = navFilter
    ? ((await page.locator(`#panel1 button[data-nav="${navFilter}"] .nav-count`).textContent()) || "").trim()
    : ((await page.locator("#navCountAll").textContent()) || "").trim();
  const p2CountText = ((await page.locator("#p2Count").textContent()) || "").trim();

  return { title, verdictBadge, aiSummary, navCountText, p2CountText };
}

export async function inspectDashboardTabs(
  page: Page,
  tabs: string[],
  timeoutMs: number
): Promise<Record<string, { selected: boolean; bodyLength: number; snippet: string }>> {
  const result: Record<string, { selected: boolean; bodyLength: number; snippet: string }> = {};
  for (const tab of tabs) {
    const tabBtn = page.locator(`.p3-tabs button[data-tab="${tab}"]`);
    await tabBtn.click({ timeout: timeoutMs });
    await page.waitForFunction(
      (expectedTab) => {
        const active = document.querySelector(`.p3-tabs button[data-tab="${expectedTab}"]`);
        return active?.getAttribute("aria-selected") === "true";
      },
      tab,
      { timeout: timeoutMs }
    );
    const bodyText = ((await page.locator("#p3Body").textContent()) || "").trim();
    result[tab] = {
      selected: true,
      bodyLength: bodyText.length,
      snippet: bodyText.slice(0, 240)
    };
  }
  return result;
}

export async function transitionTicketInDashboard(
  page: Page,
  ticketId: string,
  targetStatus: "IN_PROGRESS" | "RESOLVED" | "CLOSED",
  note: string,
  timeoutMs: number
): Promise<{
  badgeAfter: string;
  toastText: string;
  controlsDisabled: Record<string, boolean>;
  historyRowsCount: number;
  patchStatus: number;
}> {
  // Ensure ALL filter stays active so status changes don't hide the row from #p2Stream
  await page.locator('#panel1 button[data-nav="ALL"]').click();
  await page.locator("#caseNoteInput").fill(note);

  const btnLabel =
    targetStatus === "IN_PROGRESS"
      ? "Start Work"
      : targetStatus === "RESOLVED"
      ? "Mark Resolved"
      : "Close";

  const patchPromise = page.waitForResponse(
    (res) =>
      res.url().includes(`/api/cases/${encodeURIComponent(ticketId)}`) &&
      res.request().method() === "PATCH",
    { timeout: timeoutMs }
  );

  await page.locator(".case-controls button", { hasText: btnLabel }).click();
  const patchRes = await patchPromise;

  await page.waitForFunction(
    (expected) => {
      const badge = document.getElementById("p3VerdictBadge")?.textContent?.trim();
      return badge === expected;
    },
    targetStatus,
    { timeout: timeoutMs }
  );

  const badgeAfter = ((await page.locator("#p3VerdictBadge").textContent()) || "").trim();
  const toastText = ((await page.locator("#toastRegion").textContent()) || "").trim();
  const controlsDisabled = {
    startWork: await page.locator(".case-controls button", { hasText: "Start Work" }).isDisabled(),
    markResolved: await page.locator(".case-controls button", { hasText: "Mark Resolved" }).isDisabled(),
    close: await page.locator(".case-controls button", { hasText: "Close" }).isDisabled(),
    noteInput: await page.locator("#caseNoteInput").isDisabled()
  };
  const historyRowsCount = await page.locator("#p3Body table.data-table tbody tr").count();

  return {
    badgeAfter,
    toastText,
    controlsDisabled,
    historyRowsCount,
    patchStatus: patchRes.status()
  };
}

export async function snapshotContextClose(context: BrowserContext): Promise<void> {
  await context.close().catch(() => {});
}
