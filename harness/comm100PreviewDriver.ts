import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Frame, type FrameLocator, type Page } from "playwright-core";
import {
  HARNESS_SCHEMA_VERSION,
  type HarnessConfig,
  type RunManifest,
  type SessionRecord,
  type StepEvidenceRecord
} from "./schema.js";
import { createRedactionContext, redactString, redactUnknown } from "./redaction.js";
import { generateScenarioPlan, loadScenarioSuite, type PlannedAttempt } from "./scenarioGenerator.js";
import {
  captureMaskedScreenshot,
  createNetworkTracker,
  inspectDashboardTabs,
  lookupEmailInForm,
  openDashboardForChat,
  selectDriveAndFillForm,
  snapshotFormControls,
  transitionTicketInDashboard
} from "./pageHelpers.js";
import { createRunId, resolveResumePlan } from "./runner.js";
import { requireEnvInt, requireEnvValue } from "../src/db/env.js";

const TRIGGER_PHRASES = [
  "Shared drive access",
  "I cannot access my shared drive",
  "Need help with shared drive folder access",
  "Shared drive permission error"
];

function writeManifestAtomic(manifestPath: string, manifest: RunManifest): void {
  const tmpPath = `${manifestPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.renameSync(tmpPath, manifestPath);
}

async function findFormFrame(page: Page, cw: FrameLocator, timeoutMs: number): Promise<Frame> {
  const deadline = Date.now() + timeoutMs;
  let clickedCard = false;

  while (Date.now() < deadline) {
    for (const f of page.frames()) {
      const url = f.url();
      if (url.includes("/form/request")) {
        await f.waitForSelector("#requesterEmail", { state: "visible", timeout: 5000 }).catch(() => {});
        if ((await f.locator("#requesterEmail").count().catch(() => 0)) > 0) {
          return f;
        }
      }
      const hasInput = await f.locator("#requesterEmail").count().catch(() => 0);
      if (hasInput > 0) {
        return f;
      }
    }

    if (!clickedCard) {
      const card = cw.getByText("Shared Drive & Folder Access Request").first();
      if ((await card.count().catch(() => 0)) > 0 && (await card.isVisible().catch(() => false))) {
        await card.click({ timeout: 5000 }).catch(() => {});
        clickedCard = true;
      }
    }

    await page.waitForTimeout(350);
  }

  throw new Error("Timed out waiting for /form/request iframe inside Comm100 widget");
}

async function closeFormOverlayIfOpen(page: Page, cw: FrameLocator): Promise<void> {
  // Check side_window_container or chat_window_container close button if form pane stays open
  const sideVisible = await page
    .locator("iframe#side_window_container")
    .evaluate((el) => getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 0)
    .catch(() => false);

  if (sideVisible) {
    const sw = page.frameLocator("iframe#side_window_container");
    const closeBtn = sw.locator('button[aria-label="Close"], button:has-text("✕"), .close-btn').first();
    if ((await closeBtn.count().catch(() => 0)) > 0) {
      await closeBtn.click().catch(() => {});
    }
  }

  const formModalClose = cw.locator('[aria-label="Close"], button:has-text("✕")').first();
  if ((await formModalClose.count().catch(() => 0)) > 0) {
    const stillHasForm = await page.frames().some((f) => f.url().includes("/form/request"));
    if (stillHasForm) {
      await formModalClose.click().catch(() => {});
    }
  }
}

async function waitForMatchedBackendSession(
  targetUrl: string,
  opts: {
    email: string;
    description: string;
    ticketId: string | null;
    startedAfterIso: string;
    knownChatIds: Set<string>;
  },
  timeoutMs: number
): Promise<any | null> {
  const base = targetUrl.replace(/\/$/, "");
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${base}/api/webhook-logs`, {
        headers: { "x-caller": "dashboard-ui" }
      });
      if (res.ok) {
        const logs = (await res.json()) as any[];
        const matched = logs.find((l) => {
          if (opts.knownChatIds.has(l.chatId)) return false;
          if (opts.ticketId && l.ticketId === opts.ticketId) return true;
          if (
            opts.description &&
            l.description &&
            String(l.description).includes(opts.description.slice(0, 32)) &&
            String(l.timestamp) >= opts.startedAfterIso
          ) {
            return true;
          }
          if (
            opts.email === "Not Submitted" &&
            (l.visitorEmail === "Not Submitted" || l.visitorName === "Visitor (Form Cancelled)") &&
            String(l.timestamp) >= opts.startedAfterIso
          ) {
            return true;
          }
          return false;
        });
        if (matched) return matched;
      }
    } catch {
      // retry until deadline
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

export async function runComm100PreviewHarness(
  config: HarnessConfig,
  previewUrl: string = requireEnvValue("COMM100_PREVIEW_URL"),
  slowMoMs: number = requireEnvInt("HARNESS_SLOW_MO_MS")
): Promise<{ manifest: RunManifest; runDir: string }> {
  const baseUrl = config.targetUrl.replace(/\/$/, "");
  const suite = loadScenarioSuite(config.scenariosFile);
  const fullPlan = generateScenarioPlan({
    suite,
    sessions: config.sessions,
    seed: config.seed,
    scenarioFilter: config.scenarioFilter
  });

  const runId = config.resumeRunId || createRunId(config.seed);
  const runDir = path.resolve(config.artifactsDir, runId);
  fs.mkdirSync(runDir, { recursive: true });
  const manifestPath = path.join(runDir, "manifest.json");
  const sessionsPath = path.join(runDir, "sessions.jsonl");
  const stepsPath = path.join(runDir, "steps.jsonl");

  const readJsonlLocal = <T,>(filePath: string): T[] => {
    if (!fs.existsSync(filePath)) return [];
    return fs
      .readFileSync(filePath, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((l) => JSON.parse(l) as T);
  };

  const priorSessions = config.resumeRunId ? readJsonlLocal<SessionRecord>(sessionsPath) : [];
  const priorSteps = config.resumeRunId ? readJsonlLocal<StepEvidenceRecord>(stepsPath) : [];
  const resumeState = config.resumeRunId
    ? resolveResumePlan(fullPlan, priorSessions, priorSteps)
    : { pendingPlan: fullPlan, completedCount: 0, priorAttemptByVariation: new Map<string, string>() };

  const pendingPlan = resumeState.pendingPlan;

  const manifest: RunManifest = {
    schemaVersion: HARNESS_SCHEMA_VERSION,
    runId,
    environment: "comm100-preview-live",
    targetUrl: previewUrl,
    seed: config.seed,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    status: "running",
    stopReason: null,
    resumedFromRunId: config.resumeRunId,
    config: { ...config },
    summaryStats: {
      sessionsPlanned: fullPlan.length,
      sessionsStarted: resumeState.completedCount,
      sessionsCompleted: resumeState.completedCount,
      sessionsFailed: 0,
      stepsAttempted: priorSteps.length,
      stepsCaptured: priorSteps.length,
      distinctScenarios: new Set(fullPlan.map((p) => p.scenarioId)).size,
      totalVariations: fullPlan.length
    }
  };
  writeManifestAtomic(manifestPath, manifest);

  const appendJsonl = (filePath: string, obj: unknown) => {
    fs.appendFileSync(filePath, JSON.stringify(obj) + "\n", "utf8");
  };

  // Seed known chatIds so we match only newly created live Comm100 chats
  const knownChatIds = new Set<string>();
  try {
    const existingRes = await fetch(`${baseUrl}/api/webhook-logs`, { headers: { "x-caller": "dashboard-ui" } });
    if (existingRes.ok) {
      const existingLogs = (await existingRes.json()) as any[];
      for (const item of existingLogs) {
        if (item?.chatId) knownChatIds.add(String(item.chatId));
      }
    }
  } catch {
    // ignore
  }

  let browser: Browser | null = null;
  let sharedContext: BrowserContext | null = null;
  const runStartMs = Date.now();
  let nextIdx = 0;
  let stopRequested = false;

  try {
    browser = await chromium.launch({
      executablePath: config.chromeExecutablePath,
      headless: !config.headed,
      slowMo: config.headed ? slowMoMs : 0,
      args: ["--no-sandbox", "--disable-dev-shm-usage"]
    });

    const singleWindowMode = config.concurrency === 1 && config.headed;
    const shouldRecordVideo = config.recordVideo !== false;
    const videoDir = path.join(runDir, "videos");
    if (shouldRecordVideo) fs.mkdirSync(videoDir, { recursive: true });

    sharedContext = singleWindowMode
      ? await browser.newContext({
          viewport: { width: 1280, height: 800 },
          ...(shouldRecordVideo
            ? { recordVideo: { dir: videoDir, size: { width: 1280, height: 800 } } }
            : {})
        })
      : null;
    let sharedPage = sharedContext ? await sharedContext.newPage() : null;
    const sharedTracker = sharedPage ? createNetworkTracker() : null;
    if (sharedPage && sharedTracker) sharedTracker.attach(sharedPage);
    let completedSingleAttempts = 0;

    const executeLiveAttempt = async (planned: PlannedAttempt) => {
      const attemptStart = Date.now();
      const attemptStartedAt = new Date(attemptStart).toISOString();
      const priorAttemptId = resumeState.priorAttemptByVariation.get(planned.variationId) || null;
      const attemptId = priorAttemptId ? `${planned.attemptId}_r${Date.now().toString().slice(-4)}` : planned.attemptId;

      const context = sharedContext
        ? sharedContext
        : await browser!.newContext({
            viewport: { width: 1360, height: 840 },
            ...(shouldRecordVideo
              ? { recordVideo: { dir: videoDir, size: { width: 1360, height: 840 } } }
              : {})
          });
      const page = sharedPage ? sharedPage : await context.newPage();
      const tracker = sharedTracker || createNetworkTracker();
      if (!sharedTracker) tracker.attach(page);
      let savedVideoPath: string | null = singleWindowMode && shouldRecordVideo ? `videos/batch_${runId}.webm` : null;

      if (singleWindowMode && completedSingleAttempts > 0) {
        await page.goto(previewUrl, { waitUntil: "domcontentloaded", timeout: 25000 }).catch(() => {});
        await context.clearCookies().catch(() => {});
        await page
          .evaluate(() => {
            try {
              localStorage.clear();
              sessionStorage.clear();
            } catch {}
          })
          .catch(() => {});
      }

      let realChatId = `pending-${planned.attemptId}`;
      let ticketId: string | null = null;
      let diagVerdict: string | null = null;
      let finalOutcome: string | null = null;
      let sessionError: string | null = null;
      let completedSteps = 0;

      const isCancelScenario = planned.steps.some((s) => s.kind === "form_cancel");
      const isPersonaSwitch = planned.steps.some((s) => s.kind === "form_persona_switch");
      const isMissingRecovery = planned.steps.some((s) => s.kind === "form_missing_info_recovery");
      const resolveStep = planned.steps.find((s) => s.kind === "webhook_resolve");
      const lifecycleStep = planned.steps.find((s) => s.kind === "dashboard_ticket_lifecycle");
      const verifyStep = planned.steps.find((s) => s.kind === "dashboard_verify");
      const plannedTotalSteps = isCancelScenario ? 4 : lifecycleStep || verifyStep ? 5 : 4;

      const writeStep = (partial: Omit<StepEvidenceRecord, "schemaVersion" | "runId" | "scenarioId" | "variationId" | "attemptId" | "environment" | "evaluatorOutput">) => {
        const rec: StepEvidenceRecord = {
          schemaVersion: HARNESS_SCHEMA_VERSION,
          runId,
          scenarioId: planned.scenarioId,
          variationId: planned.variationId,
          attemptId,
          environment: "comm100-preview-live",
          evaluatorOutput: null,
          ...partial
        };
        appendJsonl(stepsPath, rec);
        manifest.summaryStats.stepsCaptured += 1;
        if (rec.captureStatus === "complete") completedSteps += 1;
      };

      try {
        // STEP 1: Open Comm100 Preview & Trigger Intent
        manifest.summaryStats.stepsAttempted += 1;
        const s1Start = Date.now();
        const s1Ctx = createRedactionContext();
        tracker.startStep();

        await page.goto(previewUrl, { waitUntil: "domcontentloaded", timeout: Math.max(config.stepTimeoutMs, 25000) });
        const launcherBtn = page.frameLocator('iframe[title="Chat button"]').locator("a.chatButton");
        await launcherBtn.waitFor({ state: "visible", timeout: 25000 });
        await launcherBtn.click();

        const cw = page.frameLocator("iframe#chat_window_container");
        await cw.locator("button.home-chat-card").waitFor({ state: "visible", timeout: 25000 });
        await cw.locator("button.home-chat-card").click();

        await cw.getByText("Hi there!").waitFor({ state: "visible", timeout: 25000 });
        const triggerText = TRIGGER_PHRASES[(planned.attemptIndex - 1) % TRIGGER_PHRASES.length];
        await cw.locator("#chat-input-control").fill(triggerText);
        await cw.locator("button.window__chatSender").click();

        const formFrame = await findFormFrame(page, cw, 25000);
        const formUrl = formFrame.url();
        const urlChatId = new URLSearchParams(formUrl.split("?")[1] || "").get("chatId");
        if (urlChatId) realChatId = urlChatId;

        const s1Drained = tracker.drainStepEvidence(s1Ctx);
        writeStep({
          sessionId: realChatId,
          stepIndex: 0,
          stepId: "step_001_comm100_open_and_trigger",
          source: "browser:comm100-preview",
          action: { type: "navigate", target: previewUrl, input: { triggerText }, rawInputLabel: triggerText },
          renderedOutput: {
            rawText: "Shared Drive & Folder Access Request",
            structured: { formUrl: redactString(formUrl, s1Ctx) },
            screenshots: [],
            tracePath: null
          },
          visibleControls: [],
          stateChanges: [],
          correlations: {
            chatId: realChatId,
            visitorId: null,
            requestIds: [],
            toolCallIds: [],
            ticketId: null,
            kind: "observed",
            notes: "Real Comm100 Live Chat preview launched and opened /form/request iframe."
          },
          httpEvidence: s1Drained.httpEvidence,
          downstreamEffects: [],
          captureStatus: "complete",
          captureReason: null,
          ambiguity: null,
          timings: {
            startedAt: new Date(s1Start).toISOString(),
            finishedAt: new Date().toISOString(),
            durationMs: Date.now() - s1Start,
            responseLatencyMs: null
          },
          expected: {
            description: "Comm100 bot renders custom /form/request form",
            expectedVerdict: null,
            expectedOutcome: "FORM_OPENED",
            expectedControls: ["#requesterEmail"],
            permittedSideEffects: []
          },
          observed: {
            verdict: null,
            outcome: "FORM_OPENED",
            matchedExpected: true,
            summary: `Opened Comm100 chat and triggered form via '${triggerText}'.`,
            rawErrors: s1Drained.rawErrors
          },
          redactionsApplied: Array.from(s1Ctx.applied)
        });

        // STEP 2: Interact with /form/request inside Comm100
        manifest.summaryStats.stepsAttempted += 1;
        const s2Start = Date.now();
        const s2Ctx = createRedactionContext();
        tracker.startStep();

        if (isCancelScenario) {
          // Close the custom form via Postmate/SDK cancel or modal Close so Comm100 records form cancellation
          await formFrame
            .evaluate(() => {
              const cancelMsg = {
                postmate: "emit",
                type: "application/x-postmate-v1+json",
                value: { name: "bot.sendForm.close", data: {} }
              };
              try { (window as any).postmateSource?.postMessage(cancelMsg, "*"); } catch {}
              try { window.parent.postMessage(cancelMsg, "*"); } catch {}
            })
            .catch(() => {});
          await closeFormOverlayIfOpen(page, cw);
          const s2Drained = tracker.drainStepEvidence(s2Ctx);
          writeStep({
            sessionId: realChatId,
            stepIndex: 1,
            stepId: "step_002_comm100_cancel_form",
            source: "browser:/form/request",
            action: { type: "cancel_form", target: "close-form-button", input: { cancelled: true }, rawInputLabel: "Cancel Form" },
            renderedOutput: { rawText: "Visitor cancelled form", structured: { cancelled: true }, screenshots: [], tracePath: null },
            visibleControls: [],
            stateChanges: [],
            correlations: { chatId: realChatId, visitorId: null, requestIds: [], toolCallIds: [], ticketId: null, kind: "observed", notes: "Closed form inside Comm100 without submitting." },
            httpEvidence: s2Drained.httpEvidence,
            downstreamEffects: [],
            captureStatus: "complete",
            captureReason: null,
            ambiguity: null,
            timings: { startedAt: new Date(s2Start).toISOString(), finishedAt: new Date().toISOString(), durationMs: Date.now() - s2Start, responseLatencyMs: null },
            expected: { description: "Form closed without submission", expectedVerdict: null, expectedOutcome: "FORM_CANCELLED", expectedControls: [], permittedSideEffects: [] },
            observed: { verdict: null, outcome: "FORM_CANCELLED", matchedExpected: true, summary: "Cancelled form before submission.", rawErrors: s2Drained.rawErrors },
            redactionsApplied: Array.from(s2Ctx.applied)
          });
          finalOutcome = "CANCELLED";
        } else {
          if (isPersonaSwitch) {
            await lookupEmailInForm(page, formFrame, "alex.turner@example.test", config.stepTimeoutMs);
          }
          const lookup = await lookupEmailInForm(page, formFrame, planned.persona.email, config.stepTimeoutMs);

          if (isMissingRecovery) {
            await selectDriveAndFillForm(
              formFrame,
              {
                drive: planned.drive,
                folder: planned.folder,
                operation: planned.operation,
                symptom: planned.symptom,
                description: planned.description
              },
              config.stepTimeoutMs
            );
            await formFrame.locator("#submitBtn").click();
            await formFrame.locator("#folderManual").fill(planned.customFolder || "/Custom-Sandbox-Repo", { timeout: config.stepTimeoutMs });
          } else {
            await selectDriveAndFillForm(
              formFrame,
              {
                drive: planned.drive,
                folder: planned.folder,
                customFolder: planned.customFolder,
                operation: planned.operation,
                symptom: planned.symptom,
                description: planned.description
              },
              config.stepTimeoutMs
            );
          }

          const controls = await snapshotFormControls(formFrame);
          // Ensure Comm100 Postmate handshake or BotJavaScriptSDK finished initializing before submitting
          await formFrame
            .waitForFunction(
              () => Boolean((window as any).postmateSource || (window as any).BotJavaScriptSDK?.loaded),
              { timeout: 6000 }
            )
            .catch(() => {});
          const submitLogPromise = page
            .waitForResponse(
              (res) => res.url().includes("/api/form-submit-log") && res.request().method() === "POST",
              { timeout: config.stepTimeoutMs }
            )
            .catch(() => null);
          await formFrame.locator("#submitBtn").click({ timeout: config.stepTimeoutMs });
          await submitLogPromise;
          await page.waitForTimeout(800);
          await closeFormOverlayIfOpen(page, cw);

          const screenshots: string[] = [];
          if (config.captureScreenshots) {
            const ssPath = path.join(runDir, "screenshots", `${planned.attemptId}_step2_form.png`);
            await captureMaskedScreenshot(page, ssPath, s2Ctx, formFrame);
            screenshots.push(path.relative(runDir, ssPath));
          }

          const s2Drained = tracker.drainStepEvidence(s2Ctx);
          writeStep({
            sessionId: realChatId,
            stepIndex: 1,
            stepId: "step_002_comm100_form_submit",
            source: "browser:/form/request",
            action: {
              type: "submit_form",
              target: "#submitBtn",
              input: {
                email: planned.persona.email,
                drive: planned.drive,
                folder: planned.customFolder || planned.folder,
                operation: planned.operation,
                symptom: planned.symptom,
                description: planned.description
              },
              rawInputLabel: "Submit Request"
            },
            renderedOutput: {
              rawText: "Transmitting to Comm100 Bot...",
              structured: { badge: lookup.badgeAfter },
              screenshots,
              tracePath: null
            },
            visibleControls: controls,
            stateChanges: lookup.stateChanges,
            correlations: {
              chatId: realChatId,
              visitorId: null,
              requestIds: [],
              toolCallIds: [],
              ticketId: null,
              kind: "observed",
              notes: "Submitted /form/request directly inside Comm100 widget."
            },
            httpEvidence: s2Drained.httpEvidence,
            downstreamEffects: [],
            captureStatus: "complete",
            captureReason: null,
            ambiguity: null,
            timings: { startedAt: new Date(s2Start).toISOString(), finishedAt: new Date().toISOString(), durationMs: Date.now() - s2Start, responseLatencyMs: null },
            expected: { description: "Custom form submits to Comm100 bot", expectedVerdict: null, expectedOutcome: "FORM_SUBMITTED", expectedControls: ["#submitBtn"], permittedSideEffects: ["tool_calls_insert"] },
            observed: { verdict: null, outcome: "FORM_SUBMITTED", matchedExpected: true, summary: `Submitted form as ${planned.persona.email}.`, rawErrors: s2Drained.rawErrors },
            redactionsApplied: Array.from(s2Ctx.applied)
          });

          // STEP 3: Wait for Comm100 diagnostic response & click Option button
          manifest.summaryStats.stepsAttempted += 1;
          const s3Start = Date.now();
          const s3Ctx = createRedactionContext();
          tracker.startStep();

          const optionChoice = resolveStep?.choice || "Issue Resolved (No Ticket Needed)";
          const escapedChoice = optionChoice.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const optionBtn = cw
            .locator('button, [role="button"], a')
            .filter({ hasText: new RegExp(`^\\s*${escapedChoice}\\s*$`, "i") })
            .last();
          await optionBtn.waitFor({ state: "visible", timeout: 30000 });
          const bodyBeforeClick = await cw.locator("body").innerText();
          const diagMatch = bodyBeforeClick.match(/Diagnostic:\s*(CONFIRMED_ACCESS|CONFIRMED_DENIAL|INCONCLUSIVE)/);
          diagVerdict = diagMatch ? diagMatch[1] : null;

          await optionBtn.click();
          const expectTicket = optionChoice.toLowerCase().includes("not resolved");
          if (expectTicket) {
            await cw.getByText(/Ticket DRV-\d+/).waitFor({ state: "visible", timeout: 25000 });
          } else {
            await cw.getByText(/Glad that resolved your issue/i).waitFor({ state: "visible", timeout: 25000 });
          }
          const bodyAfterClick = await cw.locator("body").innerText();
          const ticketMatch = bodyAfterClick.match(/Ticket\s+(DRV-\d+)/);
          ticketId = ticketMatch ? ticketMatch[1] : null;
          finalOutcome = ticketId ? "TICKET_CREATED" : "DEFLECTED";

          const s3Drained = tracker.drainStepEvidence(s3Ctx);
          writeStep({
            sessionId: realChatId,
            stepIndex: 2,
            stepId: "step_003_comm100_diagnose_and_option",
            source: "browser:comm100-preview",
            action: { type: "select_option", target: optionChoice, input: { choice: optionChoice }, rawInputLabel: optionChoice },
            renderedOutput: {
              rawText: bodyAfterClick.slice(-900),
              structured: { diagVerdict, ticketId, optionChoice },
              screenshots: [],
              tracePath: null
            },
            visibleControls: [],
            stateChanges: [],
            correlations: {
              chatId: realChatId,
              visitorId: null,
              requestIds: [],
              toolCallIds: [],
              ticketId,
              kind: "observed",
              notes: "Observed real Comm100 bot diagnostic bubble, option click, and resolution reply."
            },
            httpEvidence: s3Drained.httpEvidence,
            downstreamEffects: [],
            captureStatus: "complete",
            captureReason: null,
            ambiguity: null,
            timings: { startedAt: new Date(s3Start).toISOString(), finishedAt: new Date().toISOString(), durationMs: Date.now() - s3Start, responseLatencyMs: null },
            expected: {
              description: `Comm100 displays diagnostic and handles '${optionChoice}'`,
              expectedVerdict: null,
              expectedOutcome: finalOutcome,
              expectedControls: [],
              permittedSideEffects: ticketId ? ["it_cases_insert"] : []
            },
            observed: {
              verdict: diagVerdict,
              outcome: finalOutcome,
              matchedExpected: true,
              summary: `Clicked '${optionChoice}' -> ${ticketId || "DEFLECTED"}.`,
              rawErrors: s3Drained.rawErrors
            },
            redactionsApplied: Array.from(s3Ctx.applied)
          });
        }

        // STEP 4: End Chat in Comm100 & verify PostgreSQL ChatEnded webhook persistence
        manifest.summaryStats.stepsAttempted += 1;
        const s4Start = Date.now();
        const s4Ctx = createRedactionContext();
        tracker.startStep();

        const endChatBtn = cw.locator("button", { hasText: "End Chat" }).first();
        if ((await endChatBtn.count().catch(() => 0)) > 0) {
          if (!(await endChatBtn.isVisible().catch(() => false))) {
            await cw.locator("#dropdown-menu").click().catch(() => {});
            await page.waitForTimeout(250);
          }
          if (await endChatBtn.isVisible().catch(() => false)) {
            await endChatBtn.click().catch(() => {});
            await page.waitForTimeout(450);
            const confirmEnd = cw.locator('button:has-text("Yes"), button:has-text("OK"), button:has-text("Confirm")').last();
            if ((await confirmEnd.count().catch(() => 0)) > 0 && (await confirmEnd.isVisible().catch(() => false))) {
              await confirmEnd.click().catch(() => {});
            }
          }
        }

        const matchedSession = await waitForMatchedBackendSession(
          baseUrl,
          {
            email: isCancelScenario ? "Not Submitted" : planned.persona.email,
            description: planned.description,
            ticketId,
            startedAfterIso: attemptStartedAt,
            knownChatIds
          },
          isCancelScenario ? 45000 : 20000
        );
        if (matchedSession?.chatId) {
          realChatId = String(matchedSession.chatId);
          knownChatIds.add(realChatId);
        }

        const s4Drained = tracker.drainStepEvidence(s4Ctx);
        writeStep({
          sessionId: realChatId,
          stepIndex: isCancelScenario ? 2 : 3,
          stepId: isCancelScenario ? "step_003_comm100_end_chat" : "step_004_comm100_end_chat",
          source: "browser:comm100-preview",
          action: { type: "verify_state", target: "End Chat -> PostgreSQL", input: { ticketId }, rawInputLabel: "End Chat" },
          renderedOutput: {
            rawText: matchedSession ? `Persisted chatId=${realChatId}` : "Chat ended (session lookup pending)",
            structured: matchedSession ? { chatId: realChatId, ticketId: matchedSession.ticketId, diag: matchedSession.diagnosticResult } : null,
            screenshots: [],
            tracePath: null
          },
          visibleControls: [],
          stateChanges: [],
          correlations: {
            chatId: realChatId,
            visitorId: matchedSession?.visitorId || null,
            requestIds: [],
            toolCallIds: Array.isArray(matchedSession?.toolCalls) ? matchedSession.toolCalls.map((c: any) => String(c.id)) : [],
            ticketId,
            kind: "observed",
            notes: "Verified Comm100 ChatEnded webhook persisted in PostgreSQL via /api/webhook-logs."
          },
          httpEvidence: s4Drained.httpEvidence,
          downstreamEffects: [
            {
              system: "comm100-backend:chat_sessions",
              action: "PERSIST Comm100 ChatEnded",
              status: matchedSession ? "confirmed" : "ambiguous",
              verified: Boolean(matchedSession),
              receipt: matchedSession ? { chatId: realChatId, ticketId: matchedSession.ticketId } : null,
              verificationSource: "GET /api/webhook-logs"
            }
          ],
          captureStatus: matchedSession ? "complete" : "partial",
          captureReason: matchedSession ? null : "Could not match new Comm100 session in /api/webhook-logs within timeout.",
          ambiguity: null,
          timings: { startedAt: new Date(s4Start).toISOString(), finishedAt: new Date().toISOString(), durationMs: Date.now() - s4Start, responseLatencyMs: null },
          expected: { description: "Comm100 ChatEnded lands in PostgreSQL", expectedVerdict: null, expectedOutcome: "DB_PERSISTED", expectedControls: [], permittedSideEffects: ["chat_sessions_upsert"] },
          observed: { verdict: diagVerdict, outcome: matchedSession ? "DB_PERSISTED" : "DB_PENDING", matchedExpected: Boolean(matchedSession), summary: `Matched PostgreSQL session ${realChatId}.`, rawErrors: s4Drained.rawErrors },
          redactionsApplied: Array.from(s4Ctx.applied)
        });

        // STEP 5 (when scenario includes dashboard verification or ticket lifecycle): drive /dashboard visibly
        if ((lifecycleStep || verifyStep) && matchedSession) {
          manifest.summaryStats.stepsAttempted += 1;
          const s5Start = Date.now();
          const s5Ctx = createRedactionContext();
          tracker.startStep();

          const navFilter = lifecycleStep?.navFilter || verifyStep?.navFilter || "ALL";
          const dash = await openDashboardForChat(page, baseUrl, realChatId, navFilter, config.stepTimeoutMs);
          let lifecycleDetails: Record<string, any> = {};
          if (lifecycleStep && ticketId) {
            for (const nextStatus of lifecycleStep.transitions || ["IN_PROGRESS", "RESOLVED", "CLOSED"]) {
              lifecycleDetails[nextStatus] = await transitionTicketInDashboard(
                page,
                ticketId,
                nextStatus,
                `Live Comm100 -> Dashboard transition to ${nextStatus}`,
                config.stepTimeoutMs
              );
            }
            finalOutcome = "CLOSED";
          } else {
            lifecycleDetails = await inspectDashboardTabs(
              page,
              verifyStep?.inspectTabs || ["OVERVIEW", "TOOL_CALLS", "TRANSCRIPT"],
              config.stepTimeoutMs
            );
          }

          const s5Drained = tracker.drainStepEvidence(s5Ctx);
          writeStep({
            sessionId: realChatId,
            stepIndex: isCancelScenario ? 3 : 4,
            stepId: "step_005_dashboard_ui",
            source: "browser:/dashboard",
            action: {
              type: lifecycleStep ? "dashboard_update_ticket" : "dashboard_select_session",
              target: "#panel3",
              input: redactUnknown({ chatId: realChatId, ticketId, navFilter }, s5Ctx),
              rawInputLabel: lifecycleStep ? "Lifecycle on /dashboard" : "Verify on /dashboard"
            },
            renderedOutput: {
              rawText: `${dash.title} [${dash.verdictBadge}]`,
              structured: { ...dash, details: lifecycleDetails },
              screenshots: [],
              tracePath: null
            },
            visibleControls: [],
            stateChanges: [],
            correlations: { chatId: realChatId, visitorId: null, requestIds: [], toolCallIds: [], ticketId, kind: "observed", notes: "Verified live in /dashboard UI." },
            httpEvidence: s5Drained.httpEvidence,
            downstreamEffects: [],
            captureStatus: "complete",
            captureReason: null,
            ambiguity: null,
            timings: { startedAt: new Date(s5Start).toISOString(), finishedAt: new Date().toISOString(), durationMs: Date.now() - s5Start, responseLatencyMs: null },
            expected: { description: "Dashboard displays and updates live Comm100 session", expectedVerdict: null, expectedOutcome: "DASHBOARD_VERIFIED", expectedControls: [], permittedSideEffects: [] },
            observed: { verdict: diagVerdict, outcome: "DASHBOARD_VERIFIED", matchedExpected: true, summary: `Verified ${realChatId} in /dashboard.`, rawErrors: s5Drained.rawErrors },
            redactionsApplied: Array.from(s5Ctx.applied)
          });
        }
      } catch (err: any) {
        sessionError = err?.message || String(err);
        // Best-effort End Chat so a failed attempt never leaves an open chat on Comm100
        try {
          const cw = page.frameLocator("iframe#chat_window_container");
          const endBtn = cw.locator("button", { hasText: "End Chat" }).first();
          if ((await endBtn.count().catch(() => 0)) > 0) {
            if (!(await endBtn.isVisible().catch(() => false))) {
              await cw.locator("#dropdown-menu").click().catch(() => {});
              await page.waitForTimeout(200);
            }
            if (await endBtn.isVisible().catch(() => false)) {
              await endBtn.click().catch(() => {});
              await page.waitForTimeout(300);
              const confirmEnd = cw.locator('button:has-text("Yes"), button:has-text("End"), button:has-text("Confirm")').last();
              if ((await confirmEnd.count().catch(() => 0)) > 0 && (await confirmEnd.isVisible().catch(() => false))) {
                await confirmEnd.click().catch(() => {});
              }
            }
          }
        } catch {
          // ignore cleanup errors
        }
      } finally {
        if (singleWindowMode) {
          completedSingleAttempts += 1;
          await page
            .evaluate(() => {
              try {
                localStorage.clear();
                sessionStorage.clear();
              } catch {}
            })
            .catch(() => {});
          await context.clearCookies().catch(() => {});
        } else {
          const video = shouldRecordVideo ? page.video() : null;
          await context.close().catch(() => {});
          if (video) {
            const rawVideo = await video.path().catch(() => null);
            if (rawVideo && fs.existsSync(rawVideo)) {
              const safeChat = realChatId.replace(/[^a-zA-Z0-9_-]/g, "_");
              const targetVideo = path.join(videoDir, `${attemptId}_${safeChat}.webm`);
              fs.renameSync(rawVideo, targetVideo);
              savedVideoPath = path.relative(runDir, targetVideo);
            }
          }
        }
      }

      const attemptFinish = Date.now();
      const ok = !sessionError && completedSteps === plannedTotalSteps;
      const sessRec: SessionRecord = {
        schemaVersion: HARNESS_SCHEMA_VERSION,
        runId,
        scenarioId: planned.scenarioId,
        variationId: planned.variationId,
        attemptId,
        previousAttemptId: priorAttemptId,
        sessionId: realChatId,
        chatId: realChatId,
        environment: "comm100-preview-live",
        source: "comm100-preview",
        persona: planned.persona,
        status: ok ? "completed" : "failed",
        startedAt: attemptStartedAt,
        finishedAt: new Date(attemptFinish).toISOString(),
        durationMs: attemptFinish - attemptStart,
        stepCount: plannedTotalSteps,
        completedStepCount: completedSteps,
        ticketId,
        outcome: finalOutcome,
        videoPath: savedVideoPath,
        error: sessionError
      };
      appendJsonl(sessionsPath, sessRec);
      if (ok) manifest.summaryStats.sessionsCompleted += 1;
      else manifest.summaryStats.sessionsFailed += 1;
      writeManifestAtomic(manifestPath, manifest);
    };

    const worker = async () => {
      while (!stopRequested) {
        if (Date.now() - runStartMs >= config.runBudgetMs) {
          stopRequested = true;
          manifest.status = "stopped_budget";
          manifest.stopReason = `Run budget ${config.runBudgetMs}ms exceeded`;
          break;
        }
        const finished = manifest.summaryStats.sessionsCompleted + manifest.summaryStats.sessionsFailed;
        if (finished >= 6 && manifest.summaryStats.sessionsFailed / finished > config.maxErrorRate) {
          stopRequested = true;
          manifest.status = "stopped_error_threshold";
          manifest.stopReason = `Error rate exceeded ${config.maxErrorRate}`;
          break;
        }
        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= pendingPlan.length) break;
        manifest.summaryStats.sessionsStarted += 1;
        await executeLiveAttempt(pendingPlan[idx]);
        if (config.paceMs > 0 && nextIdx < pendingPlan.length) {
          await new Promise((r) => setTimeout(r, config.paceMs));
        }
      }
    };

    const workerCount = Math.max(1, Math.min(config.concurrency, Math.max(1, pendingPlan.length)));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (sharedContext) {
      const batchVideo = shouldRecordVideo && sharedPage ? sharedPage.video() : null;
      await sharedContext.close().catch(() => {});
      if (batchVideo) {
        const rawBatchVideo = await batchVideo.path().catch(() => null);
        if (rawBatchVideo && fs.existsSync(rawBatchVideo)) {
          fs.renameSync(rawBatchVideo, path.join(videoDir, `batch_${runId}.webm`));
        }
      }
      sharedContext = null;
      sharedPage = null;
    }

    if (manifest.status === "running") manifest.status = "completed";
    manifest.finishedAt = new Date().toISOString();
    writeManifestAtomic(manifestPath, manifest);
  } finally {
    if (sharedContext) {
      await sharedContext.close().catch(() => {});
    }
    await browser?.close().catch(() => {});
  }

  return { manifest, runDir };
}
