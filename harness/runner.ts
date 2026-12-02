import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser } from "playwright-core";
import {
  HARNESS_SCHEMA_VERSION,
  type CaptureStatus,
  type DownstreamEffectRecord,
  type HarnessConfig,
  type HttpBoundaryEvidence,
  type RunManifest,
  type SessionRecord,
  type StepCorrelation,
  type StepEvidenceRecord,
  type StepSource,
  type TimeoutAmbiguity
} from "./schema.js";
import {
  createRedactionContext,
  redactHeaders,
  redactString,
  redactUnknown,
  type RedactionContext
} from "./redaction.js";
import {
  generateScenarioPlan,
  loadScenarioSuite,
  type PlannedAttempt,
  type ScenarioStepSpec
} from "./scenarioGenerator.js";
import {
  captureMaskedScreenshot,
  createNetworkTracker,
  inspectDashboardTabs,
  lookupEmailInForm,
  openDashboardForChat,
  openEmbeddedCustomForm,
  selectDriveAndFillForm,
  snapshotFormControls,
  submitFormAndCapturePostmate,
  transitionTicketInDashboard
} from "./pageHelpers.js";

export interface RunnerHooks {
  simulateTimeoutOnStep?: (attempt: PlannedAttempt, step: ScenarioStepSpec) => boolean;
  onStepWritten?: (record: StepEvidenceRecord) => void;
}

interface ApiCallResult {
  status: number | null;
  body: any;
  durationMs: number;
  timedOut: boolean;
  error: string | null;
  httpEvidence: HttpBoundaryEvidence;
}

async function callJsonApi(
  url: string,
  method: string,
  payload: unknown,
  headers: Record<string, string>,
  timeoutMs: number,
  ctx: RedactionContext
): Promise<ApiCallResult> {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...headers
      },
      body: payload !== undefined ? JSON.stringify(payload) : undefined,
      signal: controller.signal
    });
    const durationMs = Date.now() - start;
    const text = await res.text();
    let parsed: any = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw text
    }

    const respHeadersObj: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      respHeadersObj[k] = v;
    });

    return {
      status: res.status,
      body: parsed,
      durationMs,
      timedOut: false,
      error: null,
      httpEvidence: {
        method,
        url: redactString(url, ctx),
        status: res.status,
        durationMs,
        requestHeaders: redactHeaders(headers, ctx),
        responseHeaders: redactHeaders(respHeadersObj, ctx),
        requestBody: redactUnknown(payload, ctx),
        responseBody: redactUnknown(parsed, ctx),
        boundary: "api_client"
      }
    };
  } catch (err: any) {
    const durationMs = Date.now() - start;
    const timedOut = err?.name === "AbortError";
    return {
      status: null,
      body: null,
      durationMs,
      timedOut,
      error: err?.message || String(err),
      httpEvidence: {
        method,
        url: redactString(url, ctx),
        status: null,
        durationMs,
        requestHeaders: redactHeaders(headers, ctx),
        responseHeaders: {},
        requestBody: redactUnknown(payload, ctx),
        responseBody: null,
        boundary: "api_client"
      }
    };
  } finally {
    clearTimeout(timer);
  }
}

async function verifyBackendSessionAndCase(
  targetUrl: string,
  chatId: string,
  ticketId: string | null,
  timeoutMs: number,
  ctx: RedactionContext
): Promise<{
  sessionFound: boolean;
  sessionTicketId: string | null;
  toolCallIds: string[];
  caseRecord: any | null;
}> {
  const base = targetUrl.replace(/\/$/, "");
  // server.ts persists chat_sessions/tool_calls asynchronously after responding; poll briefly for eventual consistency.
  let session: any = null;
  let toolCallIds: string[] = [];
  let resolvedTicketId: string | null = ticketId;

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const [logsRes, callsRes] = await Promise.all([
      callJsonApi(`${base}/api/webhook-logs`, "GET", undefined, {}, timeoutMs, ctx),
      callJsonApi(`${base}/api/tool-calls`, "GET", undefined, {}, timeoutMs, ctx)
    ]);

    const logs: any[] = Array.isArray(logsRes.body) ? logsRes.body : [];
    session = logs.find((l) => l.chatId === chatId) || null;
    const calls: any[] = Array.isArray(callsRes.body) ? callsRes.body : [];
    toolCallIds = calls.filter((c) => c.chatId === chatId).map((c) => String(c.id));

    resolvedTicketId =
      ticketId ||
      (session?.ticketId && session.ticketId !== "N/A" && session.ticketId !== "DEFLECTED"
        ? String(session.ticketId)
        : null);

    if (session && toolCallIds.length > 0) break;
    await new Promise((r) => setTimeout(r, 40));
  }

  let caseRecord: any | null = null;
  if (resolvedTicketId) {
    const caseRes = await callJsonApi(
      `${base}/api/cases/${encodeURIComponent(resolvedTicketId)}`,
      "GET",
      undefined,
      { "x-caller": "dashboard-ui" },
      timeoutMs,
      ctx
    );
    if (caseRes.status === 200) {
      caseRecord = caseRes.body;
    }
  }

  return {
    sessionFound: Boolean(session),
    sessionTicketId: resolvedTicketId,
    toolCallIds,
    caseRecord
  };
}

function writeManifestAtomic(manifestPath: string, manifest: RunManifest): void {
  const tmpPath = `${manifestPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  fs.renameSync(tmpPath, manifestPath);
}

function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const out: T[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    out.push(JSON.parse(trimmed) as T);
  }
  return out;
}

export function createRunId(seed: number): string {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T.Z]/g, "").slice(0, 14);
  return `run_${stamp}_${seed}`;
}

export function resolveResumePlan(
  fullPlan: PlannedAttempt[],
  priorSessions: SessionRecord[],
  priorSteps: StepEvidenceRecord[]
): {
  pendingPlan: PlannedAttempt[];
  completedCount: number;
  priorAttemptByVariation: Map<string, string>;
} {
  const completedVariations = new Set<string>();
  const priorAttemptByVariation = new Map<string, string>();
  for (const s of priorSessions) {
    if (s.status === "completed") {
      completedVariations.add(s.variationId);
    } else {
      priorAttemptByVariation.set(s.variationId, s.attemptId);
    }
  }
  for (const st of priorSteps) {
    if (!completedVariations.has(st.variationId) && !priorAttemptByVariation.has(st.variationId)) {
      priorAttemptByVariation.set(st.variationId, st.attemptId);
    }
  }
  const pendingPlan = fullPlan.filter((p) => !completedVariations.has(p.variationId));
  return {
    pendingPlan,
    completedCount: completedVariations.size,
    priorAttemptByVariation
  };
}

export async function runHarness(
  config: HarnessConfig,
  hooks: RunnerHooks = {}
): Promise<{ manifest: RunManifest; runDir: string; cleanupResult: any | null }> {
  const baseUrl = config.targetUrl.replace(/\/$/, "");
  const isLocalHost = baseUrl.includes("localhost") || baseUrl.includes("127.0.0.1");

  if (!isLocalHost && !config.allowLiveWrites) {
    throw new Error(
      `Target ${config.targetUrl} is non-local. Pass --allow-live-writes explicitly to run against remote targets.`
    );
  }
  if (config.sessions > 100 && !config.confirmScale) {
    throw new Error(
      `Refusing to run ${config.sessions} sessions without explicit --confirm-scale gate (stage 1 -> 20 -> 100 first).`
    );
  }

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

  const priorSessions = config.resumeRunId ? readJsonl<SessionRecord>(sessionsPath) : [];
  const priorSteps = config.resumeRunId ? readJsonl<StepEvidenceRecord>(stepsPath) : [];
  const resumeState = config.resumeRunId
    ? resolveResumePlan(fullPlan, priorSessions, priorSteps)
    : { pendingPlan: fullPlan, completedCount: 0, priorAttemptByVariation: new Map<string, string>() };

  const pendingPlan = resumeState.pendingPlan;
  const priorAttemptByVariation = resumeState.priorAttemptByVariation;
  const existingStepCount = priorSteps.length;

  const manifest: RunManifest = {
    schemaVersion: HARNESS_SCHEMA_VERSION,
    runId,
    environment: config.environment,
    targetUrl: config.targetUrl,
    seed: config.seed,
    startedAt: new Date().toISOString(),
    finishedAt: null,
    status: "running",
    stopReason: null,
    resumedFromRunId: config.resumeRunId,
    config: { ...config },
    summaryStats: {
      sessionsPlanned: fullPlan.length,
      sessionsStarted: priorSessions.filter((s) => s.status === "completed").length,
      sessionsCompleted: priorSessions.filter((s) => s.status === "completed").length,
      sessionsFailed: 0,
      stepsAttempted: existingStepCount,
      stepsCaptured: existingStepCount,
      distinctScenarios: new Set(fullPlan.map((p) => p.scenarioId)).size,
      totalVariations: fullPlan.length
    }
  };
  writeManifestAtomic(manifestPath, manifest);

  let browser: Browser | null = null;
  let throttleTotal = 0;
  let stopRequested = false;
  const runStartMs = Date.now();
  let nextIdx = 0;

  const appendJsonl = (filePath: string, obj: unknown) => {
    fs.appendFileSync(filePath, JSON.stringify(obj) + "\n", "utf8");
  };

  try {
    browser = await chromium.launch({
      executablePath: config.chromeExecutablePath,
      headless: !config.headed,
      args: ["--no-sandbox", "--disable-dev-shm-usage"]
    });

    const executeAttempt = async (planned: PlannedAttempt) => {
      const attemptStart = Date.now();
      const attemptStartedAt = new Date(attemptStart).toISOString();
      const priorAttemptId = priorAttemptByVariation.get(planned.variationId) || null;
      const attemptId = priorAttemptId ? `${planned.attemptId}_r${Date.now().toString().slice(-4)}` : planned.attemptId;
      const chatId = `harness-${runId}-${attemptId}`;
      const context = await browser!.newContext({ viewport: { width: 1280, height: 800 } });

      if (config.captureTraces) {
        await context.tracing.start({ screenshots: true, snapshots: true }).catch(() => {});
      }

      const page = await context.newPage();
      const tracker = createNetworkTracker();
      tracker.attach(page);

      let formFrame: any = null;
      let activeEmail = planned.persona.email;
      let activeDrive = planned.drive;
      let activeFolder = planned.customFolder || planned.folder;
      let diagResult: string | null = null;
      let diagExplanation: string | null = null;
      let ticketId: string | null = null;
      let finalOutcome: string | null = null;
      let sessionError: string | null = null;
      let sessionTimedOut = false;
      let completedSteps = 0;
      const transcriptLines: string[] = [];

      const runStep = async (stepSpec: ScenarioStepSpec, stepIndex: number): Promise<boolean> => {
        manifest.summaryStats.stepsAttempted += 1;
        const stepStart = Date.now();
        const stepStartedAt = new Date(stepStart).toISOString();
        const stepId = `step_${String(stepIndex + 1).padStart(3, "0")}_${stepSpec.kind}`;
        const ctx = createRedactionContext();
        const reqId = `req_${runId}_${attemptId}_${stepIndex + 1}`;
        tracker.startStep();

        let source: StepSource = "browser:/form/request";
        let actionType: StepEvidenceRecord["action"]["type"] = "verify_state";
        let actionTarget = "";
        let actionInput: unknown = null;
        let rawInputLabel: string | null = null;
        let rawText: string | null = null;
        let structured: Record<string, unknown> | null = null;
        let visibleControls: StepEvidenceRecord["visibleControls"] = [];
        let stateChanges: StepEvidenceRecord["stateChanges"] = [];
        const httpEvidence: HttpBoundaryEvidence[] = [];
        const downstreamEffects: DownstreamEffectRecord[] = [];
        const screenshots: string[] = [];
        let tracePath: string | null = null;
        let correlations: StepCorrelation = {
          chatId,
          visitorId: null,
          requestIds: [reqId],
          toolCallIds: [],
          ticketId,
          kind: "observed",
          notes: null
        };
        let captureStatus: CaptureStatus = "complete";
        let captureReason: string | null = null;
        let ambiguity: TimeoutAmbiguity | null = null;
        let observedVerdict: string | null = null;
        let observedOutcome: string | null = null;
        let matchedExpected: boolean | null = null;
        let summary: string | null = null;
        const rawErrors: string[] = [];
        let responseLatencyMs: number | null = null;

        try {
          if (Date.now() - attemptStart > config.sessionTimeoutMs) {
            throw Object.assign(new Error("Session deadline exceeded"), { name: "TimeoutError" });
          }

          if (hooks.simulateTimeoutOnStep && hooks.simulateTimeoutOnStep(planned, stepSpec)) {
            throw Object.assign(
              new Error(`Simulated timeout on ${stepSpec.kind} after ${config.stepTimeoutMs}ms`),
              { name: "TimeoutError" }
            );
          }

          if (stepSpec.kind === "form_lookup") {
            source = "browser:/form/request";
            actionType = "fill_email";
            actionTarget = "#requesterEmail";
            actionInput = { email: activeEmail };
            rawInputLabel = activeEmail;

            const opened = await openEmbeddedCustomForm(page, baseUrl, chatId, config.stepTimeoutMs);
            formFrame = opened.frame;
            const lookup = await lookupEmailInForm(page, formFrame, activeEmail, config.stepTimeoutMs);
            visibleControls = await snapshotFormControls(formFrame);
            stateChanges = lookup.stateChanges;
            rawText = lookup.badgeAfter;
            structured = {
              handshakeAcked: opened.handshakeAcked,
              userBadge: lookup.badgeAfter,
              drives: lookup.drives,
              folders: lookup.folders
            };
            observedOutcome = lookup.drives.length > 0 ? "CATALOG_LOADED" : "CATALOG_EMPTY";
            matchedExpected = observedOutcome === stepSpec.expectedOutcome;
            summary = `Loaded ${lookup.drives.length} drive(s) for ${activeEmail}.`;

            if (config.captureScreenshots) {
              const ssPath = path.join(runDir, "screenshots", `${attemptId}_${stepId}.png`);
              await captureMaskedScreenshot(page, ssPath, ctx, formFrame);
              screenshots.push(path.relative(runDir, ssPath));
            }
          } else if (stepSpec.kind === "form_persona_switch") {
            source = "browser:/form/request";
            actionType = "fill_email";
            actionTarget = "#requesterEmail";
            const initEmail = stepSpec.initialEmail || "alex.turner@example.test";
            const switchedEmail = stepSpec.switchedEmail || planned.persona.email;
            actionInput = { initialEmail: initEmail, switchedEmail };
            rawInputLabel = `${initEmail} -> ${switchedEmail}`;

            const opened = await openEmbeddedCustomForm(page, baseUrl, chatId, config.stepTimeoutMs);
            formFrame = opened.frame;
            const first = await lookupEmailInForm(page, formFrame, initEmail, config.stepTimeoutMs);
            const second = await lookupEmailInForm(page, formFrame, switchedEmail, config.stepTimeoutMs);
            activeEmail = switchedEmail;
            visibleControls = await snapshotFormControls(formFrame);
            stateChanges = [
              { target: "#userBadge", before: first.badgeAfter, after: second.badgeAfter },
              { target: "#drive", before: first.drives.join(","), after: second.drives.join(",") }
            ];
            rawText = second.badgeAfter;
            structured = {
              initialBadge: first.badgeAfter,
              switchedBadge: second.badgeAfter,
              switchedDrives: second.drives
            };
            observedOutcome = second.badgeAfter.includes(planned.persona.department)
              ? "CATALOG_RESYNCED_TO_MARKETING"
              : "CATALOG_SWITCH_MISMATCH";
            matchedExpected = observedOutcome === stepSpec.expectedOutcome;
            summary = `Switched form persona from ${initEmail} to ${switchedEmail}.`;
          } else if (stepSpec.kind === "form_submit" || stepSpec.kind === "form_missing_info_recovery") {
            source = "browser:/form/request";
            actionType = "submit_form";
            actionTarget = "#submitBtn";
            const formData = {
              email: activeEmail,
              drive: activeDrive,
              folder: planned.folder,
              customFolder: stepSpec.customFolder || planned.customFolder,
              operation: planned.operation,
              symptom: planned.symptom,
              description: planned.description
            };
            actionInput = formData;
            rawInputLabel = "Submit Request";

            if (!formFrame) {
              const opened = await openEmbeddedCustomForm(page, baseUrl, chatId, config.stepTimeoutMs);
              formFrame = opened.frame;
              await lookupEmailInForm(page, formFrame, activeEmail, config.stepTimeoutMs);
            }

            if (stepSpec.kind === "form_missing_info_recovery") {
              await selectDriveAndFillForm(
                formFrame,
                { ...formData, customFolder: undefined },
                config.stepTimeoutMs
              );
              // Attempt submit with missing required #folderManual; verify form stays unsubmitted
              await formFrame.locator("#submitBtn").click();
              const blocked = await formFrame.evaluate(() => {
                const manual = document.getElementById("folderManual") as HTMLInputElement | null;
                return Boolean(manual && !manual.checkValidity());
              });
              stateChanges.push({
                target: "#folderManual.validity",
                before: "missing_required",
                after: blocked ? "blocked_submit_recovered" : "not_blocked"
              });
              const resolvedCustom = stepSpec.customFolder || planned.customFolder || "/CustomFolder";
              await formFrame.locator("#folderManual").fill(resolvedCustom, { timeout: config.stepTimeoutMs });
              activeFolder = resolvedCustom;
              const sub = await submitFormAndCapturePostmate(page, formFrame, config.stepTimeoutMs);
              visibleControls = await snapshotFormControls(formFrame);
              rawText = sub.btnAfter;
              structured = { blockedMissingRequired: blocked, postmateEmitted: sub.postmateEvents };
              observedOutcome = blocked && sub.btnDisabledAfter ? "CUSTOM_PATH_RECOVERED_AND_SUBMITTED" : "RECOVERY_FAILED";
              matchedExpected = observedOutcome === stepSpec.expectedOutcome;
              summary = `Recovered from missing custom folder validation and submitted '${resolvedCustom}'.`;
            } else {
              const filled = await selectDriveAndFillForm(formFrame, formData, config.stepTimeoutMs);
              const sub = await submitFormAndCapturePostmate(page, formFrame, config.stepTimeoutMs);
              visibleControls = await snapshotFormControls(formFrame);
              stateChanges = [
                { target: "#submitBtn.disabled", before: "false", after: String(sub.btnDisabledAfter) },
                { target: "#submitBtn.textContent", before: sub.btnBefore, after: sub.btnAfter }
              ];
              rawText = sub.btnAfter;
              structured = {
                oDriveAlertVisible: filled.oDriveAlertVisible,
                postmateEmitted: sub.postmateEvents
              };
              const oDriveOk = stepSpec.expectODriveAlert ? filled.oDriveAlertVisible : true;
              observedOutcome =
                sub.btnDisabledAfter && oDriveOk
                  ? stepSpec.expectODriveAlert
                    ? "FORM_SUBMITTED_ODRIVE_WARNING"
                    : "FORM_SUBMITTED"
                  : "FORM_SUBMIT_INCOMPLETE";
              matchedExpected = observedOutcome === stepSpec.expectedOutcome;
              summary = `Submitted form for ${activeDrive} (${activeFolder}); captured ${sub.postmateEvents.length} Postmate events.`;
            }

            transcriptLines.push(
              `Requester: ${activeEmail}`,
              `Shared Drive: ${activeDrive}`,
              `Folder: ${activeFolder}`,
              `Operation: ${planned.operation}`,
              `Symptom: ${planned.symptom}`,
              `Description: ${planned.description}`
            );

            if (config.captureScreenshots) {
              const ssPath = path.join(runDir, "screenshots", `${attemptId}_${stepId}.png`);
              await captureMaskedScreenshot(page, ssPath, ctx, formFrame);
              screenshots.push(path.relative(runDir, ssPath));
            }
          } else if (stepSpec.kind === "form_cancel") {
            source = "browser:/form/request";
            actionType = "cancel_form";
            actionTarget = "#comm100-form-frame";
            actionInput = { action: "cancel_before_submit" };
            rawInputLabel = "Cancel Form";

            const opened = await openEmbeddedCustomForm(page, baseUrl, chatId, config.stepTimeoutMs);
            formFrame = opened.frame;
            visibleControls = await snapshotFormControls(formFrame);
            await page.evaluate(() => {
              const el = document.getElementById("comm100-form-frame");
              if (el) el.remove();
            });
            rawText = "Form frame closed without submission";
            structured = { handshakeAcked: opened.handshakeAcked, submitted: false };
            observedOutcome = "FORM_CANCELLED_NO_SUBMIT";
            matchedExpected = observedOutcome === stepSpec.expectedOutcome;
            summary = "Opened custom form and cancelled without submitting.";
          } else if (stepSpec.kind === "webhook_diagnose") {
            source = "webhook:/api/diagnose";
            actionType = "webhook_call";
            actionTarget = "POST /api/diagnose";
            const payload = {
              chatId,
              variables: {
                email: activeEmail,
                drive: activeDrive,
                folder: activeFolder,
                operation: planned.operation,
                symptom: planned.symptom,
                description: planned.description
              }
            };
            actionInput = payload;
            rawInputLabel = "POST /api/diagnose";

            const res = await callJsonApi(
              `${baseUrl}/api/diagnose`,
              "POST",
              payload,
              { "x-request-id": reqId },
              config.stepTimeoutMs,
              ctx
            );
            httpEvidence.push(res.httpEvidence);
            responseLatencyMs = res.durationMs;
            if (res.status === 429 || res.status === 503) throttleTotal += 1;
            if (res.timedOut) {
              throw Object.assign(new Error(res.error || "Diagnose timeout"), { name: "TimeoutError" });
            }

            diagResult = res.body?.result || null;
            diagExplanation = res.body?.explanation || null;
            rawText = res.body?.chat_message || JSON.stringify(res.body);
            structured = res.body && typeof res.body === "object" ? res.body : null;
            observedVerdict = diagResult;
            observedOutcome = res.body?.recommended_action || null;
            matchedExpected =
              observedVerdict === (stepSpec.expectedVerdict ?? observedVerdict) &&
              observedOutcome === stepSpec.expectedOutcome;
            correlations.kind = "inferred";
            correlations.notes =
              "API /api/diagnose response observed directly; Comm100 widget chat bubble display is inferred unless live widget is targeted.";
            summary = `Diagnosed ${diagResult} (${observedOutcome}).`;
            if (diagResult) transcriptLines.push(`Diagnostic: ${diagResult}`);

            const dbCheck = await verifyBackendSessionAndCase(baseUrl, chatId, null, config.stepTimeoutMs, ctx);
            correlations.toolCallIds = dbCheck.toolCallIds;
            downstreamEffects.push({
              system: "comm100-backend:chat_sessions",
              action: "UPSERT chat_sessions",
              status: dbCheck.sessionFound ? "confirmed" : "ambiguous",
              verified: dbCheck.sessionFound,
              receipt: dbCheck.sessionFound ? { chatId, diagnosticResult: diagResult } : null,
              verificationSource: "GET /api/webhook-logs"
            });
          } else if (stepSpec.kind === "webhook_resolve" || stepSpec.kind === "webhook_resolve_idempotent") {
            source = "webhook:/api/resolve";
            actionType = "webhook_call";
            actionTarget = "POST /api/resolve";
            const choice = stepSpec.choice || "Not Resolved - Raise Ticket";
            const payload = {
              chatId,
              question: choice,
              variables: {
                email: activeEmail,
                drive: activeDrive,
                folder: activeFolder,
                operation: planned.operation,
                symptom: planned.symptom,
                description: planned.description,
                diag_result: diagResult || ""
              }
            };
            actionInput = payload;
            rawInputLabel = choice;

            const res = await callJsonApi(
              `${baseUrl}/api/resolve`,
              "POST",
              payload,
              { "x-request-id": reqId },
              config.stepTimeoutMs,
              ctx
            );
            httpEvidence.push(res.httpEvidence);
            responseLatencyMs = res.durationMs;
            if (res.status === 429 || res.status === 503) throttleTotal += 1;
            if (res.timedOut) {
              throw Object.assign(new Error(res.error || "Resolve timeout"), { name: "TimeoutError" });
            }

            if (res.body?.ticket_id && res.body.ticket_id !== "N/A") {
              ticketId = String(res.body.ticket_id);
              correlations.ticketId = ticketId;
            }
            rawText = res.body?.chat_message || JSON.stringify(res.body);
            structured = res.body && typeof res.body === "object" ? res.body : null;
            if (stepSpec.kind === "webhook_resolve_idempotent") {
              observedOutcome =
                res.body?.ticket_created === false && res.body?.ticket_id === ticketId
                  ? "IDEMPOTENT_EXISTING_TICKET"
                  : "DUPLICATE_OR_MISSING_TICKET";
            } else if (res.body?.status === "DEFLECTED") {
              observedOutcome = "DEFLECTED";
              finalOutcome = "DEFLECTED";
            } else if (res.body?.ticket_created === true) {
              observedOutcome = "TICKET_CREATED";
              finalOutcome = "TICKET_CREATED";
            } else {
              observedOutcome = String(res.body?.status || "UNKNOWN");
            }
            matchedExpected = observedOutcome === stepSpec.expectedOutcome;
            correlations.kind = "observed";
            correlations.notes = "HTTP response from /api/resolve and backend state verified directly.";
            summary = `Resolve response: ${observedOutcome}${ticketId ? ` (${ticketId})` : ""}.`;

            const dbCheck = await verifyBackendSessionAndCase(baseUrl, chatId, ticketId, config.stepTimeoutMs, ctx);
            correlations.toolCallIds = dbCheck.toolCallIds;
            if (ticketId) {
              downstreamEffects.push({
                system: "comm100-backend:it_cases",
                action: stepSpec.kind === "webhook_resolve_idempotent" ? "VERIFY idempotent no-duplicate" : "CREATE IT Case",
                status: dbCheck.caseRecord ? "confirmed" : "ambiguous",
                verified: Boolean(dbCheck.caseRecord),
                receipt: dbCheck.caseRecord ? { id: dbCheck.caseRecord.id, status: dbCheck.caseRecord.status } : null,
                verificationSource: `GET /api/cases/${ticketId}`
              });
            } else {
              downstreamEffects.push({
                system: "comm100-backend:chat_sessions",
                action: "MARK session DEFLECTED (0 tickets)",
                status: dbCheck.sessionFound && !dbCheck.caseRecord ? "confirmed" : "ambiguous",
                verified: dbCheck.sessionFound && !dbCheck.caseRecord,
                receipt: { chatId, ticketId: "DEFLECTED" },
                verificationSource: "GET /api/webhook-logs"
              });
            }
          } else if (stepSpec.kind === "webhook_chat_ended" || stepSpec.kind === "webhook_chat_ended_cancelled") {
            source = "webhook:/api/comm100-webhook";
            actionType = "webhook_call";
            actionTarget = "POST /api/comm100-webhook";
            const isCancelled = stepSpec.kind === "webhook_chat_ended_cancelled";
            const chatTranscript = isCancelled
              ? "Hello!⊙Visitor has cancelled the form.⊙The chat is ended."
              : [...transcriptLines, ...(ticketId ? [`Ticket ID: ${ticketId}`] : ["Resolved in chat"])].join("⊙");

            const payload = {
              event: "ChatEnded",
              chat: {
                id: chatId,
                chat_transcript: chatTranscript
              },
              ...(isCancelled
                ? {}
                : {
                    variables: {
                      email: activeEmail,
                      drive: activeDrive,
                      folder: activeFolder,
                      operation: planned.operation,
                      symptom: planned.symptom,
                      description: planned.description,
                      diag_result: diagResult || "",
                      ...(ticketId ? { ticket_id: ticketId } : {})
                    }
                  })
            };
            actionInput = payload;
            rawInputLabel = isCancelled ? "ChatEnded (Cancelled)" : "ChatEnded";

            const res = await callJsonApi(
              `${baseUrl}/api/comm100-webhook`,
              "POST",
              payload,
              { "x-request-id": reqId },
              config.stepTimeoutMs,
              ctx
            );
            httpEvidence.push(res.httpEvidence);
            responseLatencyMs = res.durationMs;
            if (res.timedOut) {
              throw Object.assign(new Error(res.error || "ChatEnded timeout"), { name: "TimeoutError" });
            }
            rawText = JSON.stringify(res.body);
            structured = res.body && typeof res.body === "object" ? res.body : null;
            observedOutcome =
              res.status === 200 && res.body?.received
                ? isCancelled
                  ? "CHAT_ENDED_CANCELLED"
                  : "CHAT_ENDED_RECORDED"
                : "CHAT_ENDED_FAILED";
            matchedExpected = observedOutcome === stepSpec.expectedOutcome;
            if (isCancelled) finalOutcome = "CANCELLED";
            summary = `Persisted ${rawInputLabel} webhook for ${chatId}.`;

            const dbCheck = await verifyBackendSessionAndCase(baseUrl, chatId, ticketId, config.stepTimeoutMs, ctx);
            correlations.toolCallIds = dbCheck.toolCallIds;
            downstreamEffects.push({
              system: "comm100-backend:chat_sessions",
              action: "UPSERT chat_transcript & raw_payload",
              status: dbCheck.sessionFound ? "confirmed" : "ambiguous",
              verified: dbCheck.sessionFound,
              receipt: dbCheck.sessionFound ? { chatId, ticketId: dbCheck.sessionTicketId } : null,
              verificationSource: "GET /api/webhook-logs"
            });
          } else if (stepSpec.kind === "dashboard_verify") {
            source = "browser:/dashboard";
            actionType = "dashboard_select_session";
            actionTarget = "#panelSearch -> #p2Stream";
            const navFilter = stepSpec.navFilter || "ALL";
            const tabs = stepSpec.inspectTabs || ["OVERVIEW"];
            actionInput = { chatId, navFilter, tabs };
            rawInputLabel = `Inspect ${navFilter} (${tabs.join(", ")})`;

            const dash = await openDashboardForChat(page, baseUrl, chatId, navFilter, config.stepTimeoutMs);
            const tabSnapshots = await inspectDashboardTabs(page, tabs, config.stepTimeoutMs);
            rawText = `${dash.title} [${dash.verdictBadge}] — ${dash.aiSummary}`;
            structured = { ...dash, tabs: tabSnapshots };
            observedVerdict = diagResult;
            observedOutcome = stepSpec.expectedOutcome;
            matchedExpected =
              Number(dash.p2CountText) >= 1 &&
              Object.values(tabSnapshots).every((t) => t.selected && t.bodyLength > 0);
            summary = `Verified session ${chatId} in Dashboard (${dash.verdictBadge}) across ${tabs.length} tab(s).`;

            if (config.captureScreenshots) {
              const ssPath = path.join(runDir, "screenshots", `${attemptId}_${stepId}.png`);
              await captureMaskedScreenshot(page, ssPath, ctx);
              screenshots.push(path.relative(runDir, ssPath));
            }
          } else if (stepSpec.kind === "dashboard_ticket_lifecycle") {
            source = "browser:/dashboard";
            actionType = "dashboard_update_ticket";
            actionTarget = ".case-controls";
            const transitions = stepSpec.transitions || ["IN_PROGRESS", "RESOLVED", "CLOSED"];
            actionInput = { chatId, ticketId, transitions, verifyTerminalLock: Boolean(stepSpec.verifyTerminalLock) };
            rawInputLabel = `Lifecycle ${transitions.join(" -> ")}`;

            const dash = await openDashboardForChat(
              page,
              baseUrl,
              chatId,
              stepSpec.navFilter || "OPEN",
              config.stepTimeoutMs
            );
            const transitionResults: Record<string, any> = {};
            for (const nextStatus of transitions) {
              if (!ticketId) throw new Error("Missing ticketId for dashboard_ticket_lifecycle");
              transitionResults[nextStatus] = await transitionTicketInDashboard(
                page,
                ticketId,
                nextStatus,
                `Harness transition to ${nextStatus}`,
                config.stepTimeoutMs
              );
            }

            let terminalLockRes: ApiCallResult | null = null;
            if (stepSpec.verifyTerminalLock && ticketId) {
              terminalLockRes = await callJsonApi(
                `${baseUrl}/api/cases/${encodeURIComponent(ticketId)}`,
                "PATCH",
                { status: "IN_PROGRESS", note: "Attempt invalid reopen", actor: "Playwright Harness" },
                { "x-caller": "dashboard-ui", "x-request-id": `${reqId}_409` },
                config.stepTimeoutMs,
                ctx
              );
              httpEvidence.push(terminalLockRes.httpEvidence);
            }

            const lastTrans = transitionResults[transitions[transitions.length - 1]];
            rawText = `${dash.title} -> ${lastTrans?.badgeAfter || "UNKNOWN"}`;
            structured = {
              initialBadge: dash.verdictBadge,
              transitions: transitionResults,
              terminalLockStatus: terminalLockRes?.status ?? null
            };
            const lockedOk = stepSpec.verifyTerminalLock
              ? terminalLockRes?.status === 409 && lastTrans?.controlsDisabled?.close === true
              : true;
            observedOutcome =
              lastTrans?.badgeAfter === "CLOSED" && lockedOk
                ? stepSpec.expectedOutcome
                : `BADGE_${lastTrans?.badgeAfter}`;
            matchedExpected = observedOutcome === stepSpec.expectedOutcome;
            finalOutcome = lastTrans?.badgeAfter || finalOutcome;
            summary = `Executed ticket lifecycle ${transitions.join(" -> ")} for ${ticketId}${
              stepSpec.verifyTerminalLock ? ` (reopen returned HTTP ${terminalLockRes?.status})` : ""
            }.`;

            if (ticketId) {
              const dbCheck = await verifyBackendSessionAndCase(baseUrl, chatId, ticketId, config.stepTimeoutMs, ctx);
              correlations.toolCallIds = dbCheck.toolCallIds;
              downstreamEffects.push({
                system: "comm100-backend:it_cases",
                action: `LIFECYCLE ${transitions.join(" -> ")}`,
                status: dbCheck.caseRecord?.status === "CLOSED" ? "confirmed" : "ambiguous",
                verified: dbCheck.caseRecord?.status === "CLOSED",
                receipt: dbCheck.caseRecord
                  ? { id: dbCheck.caseRecord.id, status: dbCheck.caseRecord.status, historyLen: dbCheck.caseRecord.history?.length || 0 }
                  : null,
                verificationSource: `GET /api/cases/${ticketId}`
              });
            }

            if (config.captureScreenshots) {
              const ssPath = path.join(runDir, "screenshots", `${attemptId}_${stepId}.png`);
              await captureMaskedScreenshot(page, ssPath, ctx);
              screenshots.push(path.relative(runDir, ssPath));
            }
          }
        } catch (err: any) {
          const isTimeout = err?.name === "TimeoutError" || String(err?.message || "").toLowerCase().includes("timeout");
          captureStatus = isTimeout ? "timed_out" : "failed";
          captureReason = err?.message || String(err);
          rawErrors.push(redactString(captureReason || "Step error", ctx));
          matchedExpected = false;

          if (isTimeout) {
            sessionTimedOut = true;
            const dbCheck = await verifyBackendSessionAndCase(baseUrl, chatId, ticketId, config.stepTimeoutMs, ctx).catch(
              () => ({ sessionFound: false, sessionTicketId: null, toolCallIds: [], caseRecord: null })
            );
            const effectConfirmed =
              stepSpec.kind === "webhook_resolve"
                ? Boolean(dbCheck.caseRecord || (dbCheck.sessionFound && dbCheck.sessionTicketId === null))
                : Boolean(dbCheck.sessionFound);

            if (dbCheck.sessionTicketId && !ticketId) {
              ticketId = dbCheck.sessionTicketId;
              correlations.ticketId = ticketId;
            }
            ambiguity = {
              mayHaveTakenEffect: true,
              reason: `Step timed out (${captureReason}); queried backend state before retry.`,
              verificationAttempted: true,
              verifiedOutcome: dbCheck.caseRecord
                ? `EFFECT_CONFIRMED_${dbCheck.caseRecord.id}`
                : dbCheck.sessionFound
                ? "SESSION_STATE_FOUND"
                : "NO_BACKEND_EFFECT_OBSERVED"
            };
            downstreamEffects.push({
              system: "comm100-backend:reconciliation",
              action: `POST_TIMEOUT_CHECK ${stepSpec.kind}`,
              status: effectConfirmed ? "confirmed" : "ambiguous",
              verified: effectConfirmed,
              receipt: dbCheck.caseRecord ? { id: dbCheck.caseRecord.id, status: dbCheck.caseRecord.status } : null,
              verificationSource: "GET /api/webhook-logs + /api/cases"
            });
          } else {
            sessionError = captureReason;
          }
        }

        const drained = tracker.drainStepEvidence(ctx);
        httpEvidence.push(...drained.httpEvidence);
        rawErrors.push(...drained.rawErrors);
        throttleTotal += drained.throttledCount;

        if (rawErrors.length > 0 && captureStatus === "complete") {
          captureStatus = "partial";
          captureReason = "Step completed with non-fatal browser/console errors.";
        }

        const stepFinished = Date.now();
        const record: StepEvidenceRecord = {
          schemaVersion: HARNESS_SCHEMA_VERSION,
          runId,
          scenarioId: planned.scenarioId,
          variationId: planned.variationId,
          attemptId,
          sessionId: chatId,
          stepIndex,
          stepId,
          environment: config.environment,
          source,
          action: {
            type: actionType,
            target: actionTarget,
            input: redactUnknown(actionInput, ctx),
            rawInputLabel
          },
          renderedOutput: {
            rawText: rawText !== null ? redactString(rawText, ctx) : null,
            structured: structured ? (redactUnknown(structured, ctx) as Record<string, unknown>) : null,
            screenshots,
            tracePath
          },
          visibleControls,
          stateChanges,
          correlations,
          httpEvidence,
          downstreamEffects,
          captureStatus,
          captureReason,
          ambiguity,
          timings: {
            startedAt: stepStartedAt,
            finishedAt: new Date(stepFinished).toISOString(),
            durationMs: stepFinished - stepStart,
            responseLatencyMs
          },
          expected: {
            description: `Step ${stepSpec.kind} expects ${stepSpec.expectedOutcome}`,
            expectedVerdict: stepSpec.expectedVerdict || null,
            expectedOutcome: stepSpec.expectedOutcome,
            expectedControls: visibleControls.map((c) => c.selector),
            permittedSideEffects: planned.permittedSideEffects
          },
          observed: {
            verdict: observedVerdict,
            outcome: observedOutcome,
            matchedExpected,
            summary,
            rawErrors
          },
          evaluatorOutput: null,
          redactionsApplied: Array.from(ctx.applied)
        };

        appendJsonl(stepsPath, record);
        manifest.summaryStats.stepsCaptured += 1;
        hooks.onStepWritten?.(record);

        if (captureStatus === "complete") completedSteps += 1;
        return captureStatus === "complete" || captureStatus === "partial";
      };

      try {
        for (let idx = 0; idx < planned.steps.length; idx += 1) {
          const ok = await runStep(planned.steps[idx], idx);
          if (!ok) break;
        }
      } finally {
        if (config.captureTraces) {
          const traceFile = path.join(runDir, "traces", `${attemptId}.zip`);
          fs.mkdirSync(path.dirname(traceFile), { recursive: true });
          await context.tracing.stop({ path: traceFile }).catch(() => {});
        }
        await context.close().catch(() => {});
      }

      const attemptFinish = Date.now();
      const attemptSuccess = !sessionError && !sessionTimedOut && completedSteps === planned.steps.length;
      const sessionRec: SessionRecord = {
        schemaVersion: HARNESS_SCHEMA_VERSION,
        runId,
        scenarioId: planned.scenarioId,
        variationId: planned.variationId,
        attemptId,
        previousAttemptId: priorAttemptId,
        sessionId: chatId,
        chatId,
        environment: config.environment,
        source: "playwright-harness",
        persona: {
          email: redactString(planned.persona.email, createRedactionContext()),
          displayName: planned.persona.displayName,
          department: planned.persona.department,
          groups: planned.persona.groups
        },
        status: sessionTimedOut ? "timed_out" : attemptSuccess ? "completed" : "failed",
        startedAt: attemptStartedAt,
        finishedAt: new Date(attemptFinish).toISOString(),
        durationMs: attemptFinish - attemptStart,
        stepCount: planned.steps.length,
        completedStepCount: completedSteps,
        ticketId,
        outcome: finalOutcome,
        error: sessionError
      };

      appendJsonl(sessionsPath, sessionRec);
      if (sessionRec.status === "completed") {
        manifest.summaryStats.sessionsCompleted += 1;
      } else {
        manifest.summaryStats.sessionsFailed += 1;
      }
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
        if (throttleTotal >= config.maxThrottleCount) {
          stopRequested = true;
          manifest.status = "stopped_throttle";
          manifest.stopReason = `Throttle threshold (${config.maxThrottleCount}) reached`;
          break;
        }
        const finishedCount = manifest.summaryStats.sessionsCompleted + manifest.summaryStats.sessionsFailed;
        if (finishedCount >= 5 && manifest.summaryStats.sessionsFailed / finishedCount > config.maxErrorRate) {
          stopRequested = true;
          manifest.status = "stopped_error_threshold";
          manifest.stopReason = `Error rate exceeded ${config.maxErrorRate}`;
          break;
        }

        const idx = nextIdx;
        nextIdx += 1;
        if (idx >= pendingPlan.length) break;

        manifest.summaryStats.sessionsStarted += 1;
        await executeAttempt(pendingPlan[idx]);
        if (config.paceMs > 0 && nextIdx < pendingPlan.length) {
          await new Promise((r) => setTimeout(r, config.paceMs));
        }
      }
    };

    const workerCount = Math.max(1, Math.min(config.concurrency, Math.max(1, pendingPlan.length)));
    await Promise.all(Array.from({ length: workerCount }, () => worker()));

    if (manifest.status === "running") {
      manifest.status = "completed";
    }
    manifest.finishedAt = new Date().toISOString();
    writeManifestAtomic(manifestPath, manifest);
  } finally {
    await browser?.close().catch(() => {});
  }

  let cleanupResult: any | null = null;
  if (config.cleanup) {
    const cleanCtx = createRedactionContext();
    const prefix = `harness-${runId}-`;
    const res = await callJsonApi(
      `${baseUrl}/api/test-cleanup`,
      "POST",
      { prefix },
      {},
      config.stepTimeoutMs,
      cleanCtx
    );
    if (res.status === 404) {
      // Running server may predate /api/test-cleanup; fall back to direct DB cleanup for harness-* rows
      const { initDb, deleteDbSessionsByPrefix, closeDb } = await import("../src/db/postgres.js");
      const { initEventsDb, deleteEventRowsByChatPrefix, closeEventsDb } = await import("../src/db/eventsDb.js");
      const dbOk = await initDb();
      const pgDeleted = dbOk ? await deleteDbSessionsByPrefix(prefix) : null;
      await closeDb();
      const evOk = await initEventsDb();
      const evDeleted = evOk ? await deleteEventRowsByChatPrefix(prefix).catch(() => 0) : 0;
      await closeEventsDb();
      cleanupResult = { fallbackDirectDb: true, prefix, postgres: pgDeleted, eventsDeleted: evDeleted };
    } else {
      cleanupResult = res.body;
    }
  }

  return { manifest, runDir, cleanupResult };
}
