import { describe, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";

process.env.NODE_ENV = "test";
const { default: app, COMM100_LOGS, TOOL_CALL_LOGS } = await import("../src/server.js");
import {
  createRedactionContext,
  redactHeaders,
  redactString,
  redactUnknown
} from "../harness/redaction.js";
import { generateScenarioPlan, loadScenarioSuite } from "../harness/scenarioGenerator.js";
import { importAndValidateRun } from "../harness/importer.js";
import { resolveResumePlan, runHarness } from "../harness/runner.js";
import {
  HARNESS_SCHEMA_VERSION,
  type RunManifest,
  type SessionRecord,
  type StepEvidenceRecord
} from "../harness/schema.js";

function makeStep(overrides: Partial<StepEvidenceRecord> = {}): StepEvidenceRecord {
  return {
    schemaVersion: HARNESS_SCHEMA_VERSION,
    runId: "run_test_1",
    scenarioId: "SCN-001-ROUTINE-DEFLECTION",
    variationId: "var_1",
    attemptId: "att_0001",
    sessionId: "harness-run_test_1-att_0001",
    stepIndex: 0,
    stepId: "step_001_form_lookup",
    environment: "test",
    source: "browser:/form/request",
    action: {
      type: "fill_email",
      target: "#requesterEmail",
      input: { email: "alex.turner@example.test" },
      rawInputLabel: "alex.turner@example.test"
    },
    renderedOutput: {
      rawText: "👤 Alex Turner (Finance)",
      structured: { drives: ["Finance Share (M365)"] },
      screenshots: [],
      tracePath: null
    },
    visibleControls: [],
    stateChanges: [],
    correlations: {
      chatId: "harness-run_test_1-att_0001",
      visitorId: null,
      requestIds: ["req_1"],
      toolCallIds: ["call_1"],
      ticketId: null,
      kind: "observed",
      notes: null
    },
    httpEvidence: [
      {
        method: "GET",
        url: "http://localhost:3000/api/catalog",
        status: 200,
        durationMs: 4,
        requestHeaders: {},
        responseHeaders: {},
        requestBody: null,
        responseBody: { department: "Finance" },
        boundary: "browser_network"
      }
    ],
    downstreamEffects: [
      {
        system: "comm100-backend:tool_calls",
        action: "INSERT",
        status: "confirmed",
        verified: true,
        receipt: { id: "call_1" },
        verificationSource: "GET /api/tool-calls"
      }
    ],
    captureStatus: "complete",
    captureReason: null,
    ambiguity: null,
    timings: {
      startedAt: "2026-12-01T10:00:00.000Z",
      finishedAt: "2026-12-01T10:00:00.050Z",
      durationMs: 50,
      responseLatencyMs: 4
    },
    expected: {
      description: "Loads Finance catalog",
      expectedVerdict: null,
      expectedOutcome: "CATALOG_LOADED",
      expectedControls: ["#drive"],
      permittedSideEffects: []
    },
    observed: {
      verdict: null,
      outcome: "CATALOG_LOADED",
      matchedExpected: true,
      summary: "Loaded Finance drives.",
      rawErrors: []
    },
    evaluatorOutput: null,
    redactionsApplied: [],
    ...overrides
  };
}

describe("Playwright Harness Core Guarantees", () => {
  test("Redaction masks sensitive headers, IPs, tokens, and non-.test emails while preserving .test and UA versions", () => {
    const ctx = createRedactionContext();
    const headers = redactHeaders(
      {
        authorization: "Bearer secret-jwt-token",
        cookie: "session=abc123",
        "cf-connecting-ip": "203.0.113.9",
        "user-agent": "Mozilla/5.0 HeadlessChrome/151.0.0.0 Safari/537.36"
      },
      ctx
    );
    assert.equal(headers.authorization, "[REDACTED]");
    assert.equal(headers.cookie, "[REDACTED]");
    assert.equal(headers["cf-connecting-ip"], "[REDACTED]");
    assert.ok(headers["user-agent"].includes("HeadlessChrome/151.0.0.0"));

    const body = redactUnknown(
      {
        email: "jane.doe@company.com",
        synthetic: "alex.turner@example.test",
        ip: "10.24.5.8",
        password: "super-secret-password",
        note: "Bearer abc.def.ghi from 198.51.100.4"
      },
      ctx
    ) as Record<string, unknown>;

    assert.equal(body.email, "j***e@company.com");
    assert.equal(body.synthetic, "alex.turner@example.test");
    assert.equal(body.ip, "[REDACTED_IP]");
    assert.equal(body.password, "[REDACTED]");
    assert.ok(String(body.note).includes("Bearer [REDACTED_TOKEN]"));
    assert.ok(String(body.note).includes("[REDACTED_IP]"));
    assert.equal(redactString("127.0.0.1", ctx), "127.0.0.1");
  });

  test("Seeded scenario generator is deterministic and distinguishes scenario coverage from variations", () => {
    const suite = loadScenarioSuite("harness/scenarios/v1/scenarios.json");
    const planA = generateScenarioPlan({ suite, sessions: 20, seed: 4201 });
    const planB = generateScenarioPlan({ suite, sessions: 20, seed: 4201 });
    const planC = generateScenarioPlan({ suite, sessions: 20, seed: 9999 });

    assert.equal(planA.length, 20);
    assert.deepEqual(planA, planB);
    assert.notDeepEqual(
      planA.map((p) => p.description),
      planC.map((p) => p.description)
    );

    const distinctScenarios = new Set(planA.map((p) => p.scenarioId));
    const distinctVariations = new Set(planA.map((p) => p.variationId));
    assert.equal(distinctScenarios.size, suite.scenarios.length);
    assert.equal(distinctVariations.size, 20);
  });

  test("Importer validates ordering, correlation provenance, null preservation, and deduplication", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "harness-import-test-"));
    try {
      const manifest: RunManifest = {
        schemaVersion: HARNESS_SCHEMA_VERSION,
        runId: "run_test_1",
        environment: "test",
        targetUrl: "http://localhost:3000",
        seed: 4201,
        startedAt: "2026-12-01T10:00:00.000Z",
        finishedAt: "2026-12-01T10:00:05.000Z",
        status: "completed",
        stopReason: null,
        resumedFromRunId: null,
        config: {
          environment: "test",
          targetUrl: "http://localhost:3000",
          chromeExecutablePath: "/opt/google/chrome/google-chrome",
          headed: false,
          seed: 4201,
          sessions: 1,
          concurrency: 1,
          paceMs: 0,
          stepTimeoutMs: 5000,
          sessionTimeoutMs: 10000,
          runBudgetMs: 60000,
          maxErrorRate: 0.25,
          maxThrottleCount: 5,
          artifactsDir: tmpDir,
          scenariosFile: "harness/scenarios/v1/scenarios.json",
          scenarioFilter: [],
          captureScreenshots: false,
          captureTraces: false,
          cleanup: false,
          allowLiveWrites: true,
          confirmScale: false,
          resumeRunId: null
        },
        summaryStats: {
          sessionsPlanned: 1,
          sessionsStarted: 1,
          sessionsCompleted: 1,
          sessionsFailed: 0,
          stepsAttempted: 2,
          stepsCaptured: 2,
          distinctScenarios: 1,
          totalVariations: 1
        }
      };
      fs.writeFileSync(path.join(tmpDir, "manifest.json"), JSON.stringify(manifest), "utf8");

      const sess: SessionRecord = {
        schemaVersion: HARNESS_SCHEMA_VERSION,
        runId: "run_test_1",
        scenarioId: "SCN-001-ROUTINE-DEFLECTION",
        variationId: "var_1",
        attemptId: "att_0001",
        previousAttemptId: null,
        sessionId: "harness-run_test_1-att_0001",
        chatId: "harness-run_test_1-att_0001",
        environment: "test",
        source: "playwright-harness",
        persona: {
          email: "alex.turner@example.test",
          displayName: "Alex Turner",
          department: "Finance",
          groups: ["SG-Finance-Team"]
        },
        status: "completed",
        startedAt: "2026-12-01T10:00:00.000Z",
        finishedAt: "2026-12-01T10:00:05.000Z",
        durationMs: 5000,
        stepCount: 2,
        completedStepCount: 2,
        ticketId: null,
        outcome: "DEFLECTED",
        error: null
      };
      // Write duplicate session record to test session deduplication
      fs.writeFileSync(
        path.join(tmpDir, "sessions.jsonl"),
        [JSON.stringify(sess), JSON.stringify(sess)].join("\n") + "\n",
        "utf8"
      );

      const step0Partial = makeStep({ stepIndex: 0, stepId: "step_001_form_lookup", captureStatus: "partial" });
      const step0Complete = makeStep({ stepIndex: 0, stepId: "step_001_form_lookup", captureStatus: "complete" });
      const step1Inferred = makeStep({
        stepIndex: 1,
        stepId: "step_002_webhook_diagnose",
        source: "webhook:/api/diagnose",
        correlations: {
          chatId: "harness-run_test_1-att_0001",
          visitorId: null,
          requestIds: ["req_2"],
          toolCallIds: ["call_2"],
          ticketId: null,
          kind: "inferred",
          notes: "Comm100 bubble display inferred"
        },
        renderedOutput: {
          rawText: "Diagnostic: CONFIRMED_ACCESS",
          structured: { result: "CONFIRMED_ACCESS" },
          screenshots: [],
          tracePath: null
        },
        observed: {
          verdict: "CONFIRMED_ACCESS",
          outcome: "SELF_RESOLVE",
          matchedExpected: true,
          summary: "Diagnosed CONFIRMED_ACCESS.",
          rawErrors: []
        }
      });

      fs.writeFileSync(
        path.join(tmpDir, "steps.jsonl"),
        [step0Partial, step0Complete, step1Inferred].map((s) => JSON.stringify(s)).join("\n") + "\n",
        "utf8"
      );

      const report = importAndValidateRun(tmpDir);
      assert.equal(report.summary.roundTripFidelityPassed, true);
      assert.equal(report.summary.duplicateSessionsDropped, 1);
      assert.equal(report.summary.duplicateStepsDropped, 1);
      assert.equal(report.summary.stepsDeduplicated, 2);
      assert.equal(report.summary.captureCompletenessRate, 1);

      const exported = fs
        .readFileSync(path.join(tmpDir, "evaluation-import.jsonl"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as StepEvidenceRecord);
      assert.equal(exported[0].captureStatus, "complete");
      assert.equal(exported[0].correlations.kind, "observed");
      assert.equal(exported[1].correlations.kind, "inferred");
      assert.equal(exported[1].evaluatorOutput, null);

      // Verify importer rejects non-monotonic ordering and summary overwrite
      const badStep = makeStep({
        stepIndex: 0,
        stepId: "step_003_out_of_order",
        observed: {
          verdict: null,
          outcome: "CATALOG_LOADED",
          matchedExpected: true,
          summary: "👤 Alex Turner (Finance)",
          rawErrors: []
        }
      });
      fs.appendFileSync(path.join(tmpDir, "steps.jsonl"), JSON.stringify(badStep) + "\n", "utf8");
      const badReport = importAndValidateRun(tmpDir);
      assert.equal(badReport.summary.roundTripFidelityPassed, false);
      assert.ok(badReport.fidelityErrors.some((e) => e.kind === "ordering"));
      assert.ok(badReport.fidelityErrors.some((e) => e.kind === "summary_overwrite"));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  test("In-process server enforces isolation, timeout reconciliation, and prefix-restricted cleanup", async () => {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    const chatA = "harness-unit-sess-A";
    const chatB = "harness-unit-sess-B";

    try {
      // Session A creates a ticket; Session B deflects — verify zero cross-session bleed
      const resA = await fetch(`${baseUrl}/api/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: chatA,
          question: "Not Resolved - Raise Ticket",
          variables: {
            email: "jordan.lee@example.test",
            drive: "Finance Share (M365)",
            folder: "/Invoices",
            operation: "Write (Edit files)",
            symptom: "Access Denied",
            description: "Session A write denied"
          }
        })
      });
      const bodyA: any = await resA.json();
      assert.equal(resA.status, 200);
      assert.equal(bodyA.ticket_created, true);
      assert.ok(String(bodyA.ticket_id).startsWith("DRV-"));

      const resB = await fetch(`${baseUrl}/api/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: chatB,
          question: "Issue Resolved (No Ticket Needed)",
          variables: {
            email: "alex.turner@example.test",
            drive: "Finance Share (M365)",
            folder: "/Reports",
            operation: "Read (View files)",
            symptom: "Cannot Open",
            description: "Session B deflected"
          }
        })
      });
      const bodyB: any = await resB.json();
      assert.equal(resB.status, 200);
      assert.equal(bodyB.status, "DEFLECTED");
      assert.equal(bodyB.ticket_created, false);

      // Timeout recovery / idempotency check: querying webhook-logs confirms ticket A exists and retry returns existing ticket
      const logsRes = await fetch(`${baseUrl}/api/webhook-logs`);
      const logs: any[] = await logsRes.json();
      const foundA = logs.find((l) => l.chatId === chatA);
      const foundB = logs.find((l) => l.chatId === chatB);
      assert.equal(foundA?.ticketId, bodyA.ticket_id);
      assert.equal(foundB?.ticketId, "DEFLECTED");

      const retryA = await fetch(`${baseUrl}/api/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chatId: chatA,
          question: "Not Resolved - Raise Ticket",
          variables: { email: "jordan.lee@example.test", drive: "Finance Share (M365)", folder: "/Invoices" }
        })
      });
      const retryBodyA: any = await retryA.json();
      assert.equal(retryBodyA.ticket_created, false);
      assert.equal(retryBodyA.ticket_id, bodyA.ticket_id);

      // Reject non-harness prefix cleanup
      const badCleanup = await fetch(`${baseUrl}/api/test-cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefix: "prod-" })
      });
      assert.equal(badCleanup.status, 400);

      // Clean up harness-unit- records
      const okCleanup = await fetch(`${baseUrl}/api/test-cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefix: "harness-unit-" })
      });
      const cleanBody: any = await okCleanup.json();
      assert.equal(okCleanup.status, 200);
      assert.equal(cleanBody.ok, true);
      assert.equal(cleanBody.memory.deletedSessions, 2);
      assert.equal(cleanBody.memory.deletedCases, 1);
      assert.ok(!COMM100_LOGS.some((l) => l.chatId.startsWith("harness-unit-")));
      assert.ok(!TOOL_CALL_LOGS.some((c) => c.chatId?.startsWith("harness-unit-")));
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test("Resume skips completed attempts, links interrupted attempts, and enforces scale gate", async () => {
    const suite = loadScenarioSuite("harness/scenarios/v1/scenarios.json");
    const fullPlan = generateScenarioPlan({ suite, sessions: 3, seed: 4201 });
    const completedSess: SessionRecord = {
      schemaVersion: HARNESS_SCHEMA_VERSION,
      runId: "run_resume_test",
      scenarioId: fullPlan[0].scenarioId,
      variationId: fullPlan[0].variationId,
      attemptId: fullPlan[0].attemptId,
      previousAttemptId: null,
      sessionId: "harness-run_resume_test-att_0001",
      chatId: "harness-run_resume_test-att_0001",
      environment: "test",
      source: "playwright-harness",
      persona: fullPlan[0].persona,
      status: "completed",
      startedAt: "2026-12-01T10:00:00.000Z",
      finishedAt: "2026-12-01T10:00:01.000Z",
      durationMs: 1000,
      stepCount: 1,
      completedStepCount: 1,
      ticketId: null,
      outcome: "DEFLECTED",
      error: null
    };
    const partialStep = makeStep({
      scenarioId: fullPlan[1].scenarioId,
      variationId: fullPlan[1].variationId,
      attemptId: fullPlan[1].attemptId,
      captureStatus: "timed_out",
      ambiguity: {
        mayHaveTakenEffect: true,
        reason: "Timed out mid-attempt",
        verificationAttempted: true,
        verifiedOutcome: "NO_BACKEND_EFFECT_OBSERVED"
      }
    });

    const res = resolveResumePlan(fullPlan, [completedSess], [partialStep]);
    assert.equal(res.completedCount, 1);
    assert.equal(res.pendingPlan.length, 2);
    assert.equal(res.pendingPlan[0].variationId, fullPlan[1].variationId);
    assert.equal(res.priorAttemptByVariation.get(fullPlan[1].variationId), fullPlan[1].attemptId);

    // Scale gate blocks >100 sessions without confirmScale
    await assert.rejects(
      () =>
        runHarness({
          environment: "local-test",
          targetUrl: "http://localhost:3000",
          chromeExecutablePath: "/opt/google/chrome/google-chrome",
          headed: false,
          seed: 4201,
          sessions: 101,
          concurrency: 1,
          paceMs: 0,
          stepTimeoutMs: 5000,
          sessionTimeoutMs: 10000,
          runBudgetMs: 10000,
          maxErrorRate: 0.25,
          maxThrottleCount: 5,
          artifactsDir: os.tmpdir(),
          scenariosFile: "harness/scenarios/v1/scenarios.json",
          scenarioFilter: [],
          captureScreenshots: false,
          captureTraces: false,
          cleanup: false,
          allowLiveWrites: true,
          confirmScale: false,
          resumeRunId: null
        }),
      /confirm-scale/
    );
  });

  test("Dashboard embeds Simulate Chats (Playwright) UI and Playwright API enforces safe defaults and path validation", async () => {
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const { port } = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${port}`;
    const localCfgPath = path.resolve("harness.config.local.json");
    const hadLocalCfg = fs.existsSync(localCfgPath);
    const prevLocalCfg = hadLocalCfg ? fs.readFileSync(localCfgPath, "utf8") : "";

    try {
      const dashRes = await fetch(`${baseUrl}/dashboard`);
      assert.equal(dashRes.status, 200);
      const html = await dashRes.text();
      assert.ok(html.includes('data-nav="SIMULATE_CHATS"'));
      assert.ok(html.includes("Simulate Chats (Playwright)"));
      assert.ok(html.includes("Configure Chat Batch"));

      const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
      assert.ok(scriptMatch && scriptMatch[1]);
      assert.doesNotThrow(() => new Function(scriptMatch[1]));

      const stateRes = await fetch(`${baseUrl}/api/playwright/state`);
      assert.equal(stateRes.status, 200);
      const state: any = await stateRes.json();
      assert.equal(state.config.concurrency, 1);
      assert.equal(state.config.slowMoMs, 150);
      assert.ok(Array.isArray(state.scenarios) && state.scenarios.length >= 8);

      const cfgRes = await fetch(`${baseUrl}/api/playwright/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessions: 5, concurrency: 1, slowMoMs: 200, paceMs: 1200 })
      });
      assert.equal(cfgRes.status, 200);
      const cfgBody: any = await cfgRes.json();
      assert.equal(cfgBody.config.sessions, 5);
      assert.equal(cfgBody.config.concurrency, 1);
      assert.equal(cfgBody.config.slowMoMs, 200);

      // Verify path traversal & extension guard on video route
      const badVideo = await fetch(`${baseUrl}/api/playwright/runs/run_123/videos/evil.txt`);
      assert.equal(badVideo.status, 400);
      const badRun = await fetch(`${baseUrl}/api/playwright/runs/..%2F..%2Fetc/videos/test.webm`);
      assert.equal(badRun.status, 400);
    } finally {
      if (hadLocalCfg) {
        fs.writeFileSync(localCfgPath, prevLocalCfg, "utf8");
      } else if (fs.existsSync(localCfgPath)) {
        fs.unlinkSync(localCfgPath);
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
