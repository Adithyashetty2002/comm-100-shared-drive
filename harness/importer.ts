import fs from "node:fs";
import path from "node:path";
import {
  HARNESS_SCHEMA_VERSION,
  type RunManifest,
  type SessionRecord,
  type StepEvidenceRecord
} from "./schema.js";

export interface FidelityError {
  kind: "schema" | "ordering" | "provenance" | "null_preservation" | "summary_overwrite";
  attemptId: string;
  stepId: string;
  message: string;
}

export interface LatencyStats {
  count: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

export interface QualificationReport {
  schemaVersion: string;
  runId: string;
  generatedAt: string;
  summary: {
    sessionsPlanned: number;
    sessionsStarted: number;
    sessionsCompleted: number;
    sessionsFailed: number;
    distinctScenarioCoverage: number;
    totalScenarioCatalogSize: number;
    distinctVariationCount: number;
    stepsAttempted: number;
    stepsCapturedRaw: number;
    stepsDeduplicated: number;
    duplicateStepsDropped: number;
    duplicateSessionsDropped: number;
    captureCompletenessRate: number;
    ambiguousOutcomesCount: number;
    transportSuccessRate: number;
    expectedBehaviorMatchRate: number;
    verifiedDownstreamEffectRate: number;
    stepDurationLatency: LatencyStats;
    httpResponseLatency: LatencyStats;
    roundTripFidelityPassed: boolean;
    fidelityErrorsCount: number;
  };
  fidelityErrors: FidelityError[];
  scenarioBreakdown: Record<string, { sessions: number; completed: number; steps: number; matchedSteps: number }>;
  representativeEvidence: {
    successes: Array<{ attemptId: string; stepId: string; scenarioId: string; source: string; outcome: string | null; ticketId: string | null }>;
    failuresOrAmbiguous: Array<{ attemptId: string; stepId: string; scenarioId: string; captureStatus: string; reason: string | null; ambiguity: unknown }>;
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function computeLatencyStats(values: number[]): LatencyStats {
  if (values.length === 0) {
    return { count: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50Ms: percentile(sorted, 50),
    p95Ms: percentile(sorted, 95),
    p99Ms: percentile(sorted, 99),
    maxMs: sorted[sorted.length - 1]
  };
}

function readJsonl<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const rows: T[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    rows.push(JSON.parse(trimmed) as T);
  }
  return rows;
}

export function importAndValidateRun(runDirInput: string): QualificationReport {
  const runDir = path.resolve(runDirInput);
  const manifestPath = path.join(runDir, "manifest.json");
  const sessionsPath = path.join(runDir, "sessions.jsonl");
  const stepsPath = path.join(runDir, "steps.jsonl");

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as RunManifest;
  const rawSessions = readJsonl<SessionRecord>(sessionsPath);
  const rawSteps = readJsonl<StepEvidenceRecord>(stepsPath);

  // Deduplicate sessions by attemptId (keep latest attempt state)
  const dedupSessionsMap = new Map<string, SessionRecord>();
  let duplicateSessionsDropped = 0;
  for (const s of rawSessions) {
    if (dedupSessionsMap.has(s.attemptId)) {
      duplicateSessionsDropped += 1;
    }
    dedupSessionsMap.set(s.attemptId, s);
  }
  const sessions = Array.from(dedupSessionsMap.values());

  // Deduplicate steps by (attemptId, stepId) preserving first complete capture (or latest)
  const dedupStepsMap = new Map<string, StepEvidenceRecord>();
  let duplicateStepsDropped = 0;
  for (const st of rawSteps) {
    const key = `${st.attemptId}::${st.stepId}`;
    if (dedupStepsMap.has(key)) {
      duplicateStepsDropped += 1;
      const existing = dedupStepsMap.get(key)!;
      if (existing.captureStatus !== "complete" && st.captureStatus === "complete") {
        dedupStepsMap.set(key, st);
      }
      continue;
    }
    dedupStepsMap.set(key, st);
  }
  const steps = Array.from(dedupStepsMap.values());

  const fidelityErrors: FidelityError[] = [];
  const lastIndexByAttempt = new Map<string, number>();

  for (const st of steps) {
    if (st.schemaVersion !== HARNESS_SCHEMA_VERSION) {
      fidelityErrors.push({
        kind: "schema",
        attemptId: st.attemptId,
        stepId: st.stepId,
        message: `Unexpected schemaVersion '${st.schemaVersion}'`
      });
    }

    const prevIdx = lastIndexByAttempt.get(st.attemptId);
    if (prevIdx !== undefined && st.stepIndex <= prevIdx) {
      fidelityErrors.push({
        kind: "ordering",
        attemptId: st.attemptId,
        stepId: st.stepId,
        message: `Non-monotonic stepIndex ${st.stepIndex} after ${prevIdx}`
      });
    }
    lastIndexByAttempt.set(st.attemptId, st.stepIndex);

    if (st.correlations.kind !== "observed" && st.correlations.kind !== "inferred") {
      fidelityErrors.push({
        kind: "provenance",
        attemptId: st.attemptId,
        stepId: st.stepId,
        message: `Invalid correlation kind '${String(st.correlations.kind)}'`
      });
    }

    if (st.evaluatorOutput !== null) {
      fidelityErrors.push({
        kind: "null_preservation",
        attemptId: st.attemptId,
        stepId: st.stepId,
        message: "evaluatorOutput must remain null during capture and import"
      });
    }

    if (
      st.observed.summary !== null &&
      st.renderedOutput.rawText !== null &&
      st.observed.summary === st.renderedOutput.rawText
    ) {
      fidelityErrors.push({
        kind: "summary_overwrite",
        attemptId: st.attemptId,
        stepId: st.stepId,
        message: "Test summary equals raw renderedOutput.rawText"
      });
    }
  }

  // Write round-trip verified export JSONL (preserving nulls explicitly)
  const exportPath = path.join(runDir, "evaluation-import.jsonl");
  const exportLines = steps.map((st) => JSON.stringify(st));
  fs.writeFileSync(exportPath, exportLines.join("\n") + (exportLines.length ? "\n" : ""), "utf8");

  // Verify exact round-trip JSON parse fidelity on the exported file
  const reimported = readJsonl<StepEvidenceRecord>(exportPath);
  if (reimported.length !== steps.length) {
    fidelityErrors.push({
      kind: "schema",
      attemptId: "*",
      stepId: "*",
      message: `Round-trip count mismatch: expected ${steps.length}, got ${reimported.length}`
    });
  } else {
    for (let i = 0; i < steps.length; i += 1) {
      if (
        reimported[i].renderedOutput.rawText !== steps[i].renderedOutput.rawText ||
        reimported[i].evaluatorOutput !== steps[i].evaluatorOutput ||
        reimported[i].correlations.kind !== steps[i].correlations.kind
      ) {
        fidelityErrors.push({
          kind: "null_preservation",
          attemptId: steps[i].attemptId,
          stepId: steps[i].stepId,
          message: "Round-trip re-read altered rawText, evaluatorOutput, or correlation provenance"
        });
      }
    }
  }

  const completeSteps = steps.filter((s) => s.captureStatus === "complete").length;
  const ambiguousCount = steps.filter((s) => s.ambiguity !== null).length;

  const stepsWithHttp = steps.filter((s) => s.httpEvidence.length > 0);
  const transportSuccessCount = stepsWithHttp.filter((s) =>
    s.httpEvidence.every((h) => h.status !== null && h.status < 500)
  ).length;

  const stepsWithExpectation = steps.filter((s) => s.observed.matchedExpected !== null);
  const matchedExpectationCount = stepsWithExpectation.filter((s) => s.observed.matchedExpected === true).length;

  const stepsWithDownstream = steps.filter((s) => s.downstreamEffects.length > 0);
  const verifiedDownstreamCount = stepsWithDownstream.filter((s) =>
    s.downstreamEffects.every((d) => d.verified === true)
  ).length;

  const scenarioBreakdown: QualificationReport["scenarioBreakdown"] = {};
  for (const sess of sessions) {
    if (!scenarioBreakdown[sess.scenarioId]) {
      scenarioBreakdown[sess.scenarioId] = { sessions: 0, completed: 0, steps: 0, matchedSteps: 0 };
    }
    scenarioBreakdown[sess.scenarioId].sessions += 1;
    if (sess.status === "completed") scenarioBreakdown[sess.scenarioId].completed += 1;
  }
  for (const st of steps) {
    if (!scenarioBreakdown[st.scenarioId]) {
      scenarioBreakdown[st.scenarioId] = { sessions: 0, completed: 0, steps: 0, matchedSteps: 0 };
    }
    scenarioBreakdown[st.scenarioId].steps += 1;
    if (st.observed.matchedExpected) scenarioBreakdown[st.scenarioId].matchedSteps += 1;
  }

  const stepDurations = steps.map((s) => s.timings.durationMs);
  const httpLatencies = steps
    .map((s) => s.timings.responseLatencyMs)
    .filter((n): n is number => typeof n === "number");

  const report: QualificationReport = {
    schemaVersion: HARNESS_SCHEMA_VERSION,
    runId: manifest.runId,
    generatedAt: new Date().toISOString(),
    summary: {
      sessionsPlanned: manifest.summaryStats.sessionsPlanned,
      sessionsStarted: sessions.length,
      sessionsCompleted: sessions.filter((s) => s.status === "completed").length,
      sessionsFailed: sessions.filter((s) => s.status !== "completed").length,
      distinctScenarioCoverage: new Set(sessions.map((s) => s.scenarioId)).size,
      totalScenarioCatalogSize: manifest.summaryStats.distinctScenarios,
      distinctVariationCount: new Set(sessions.map((s) => s.variationId)).size,
      stepsAttempted: manifest.summaryStats.stepsAttempted,
      stepsCapturedRaw: rawSteps.length,
      stepsDeduplicated: steps.length,
      duplicateStepsDropped,
      duplicateSessionsDropped,
      captureCompletenessRate: steps.length > 0 ? Number((completeSteps / steps.length).toFixed(4)) : 0,
      ambiguousOutcomesCount: ambiguousCount,
      transportSuccessRate:
        stepsWithHttp.length > 0 ? Number((transportSuccessCount / stepsWithHttp.length).toFixed(4)) : 1,
      expectedBehaviorMatchRate:
        stepsWithExpectation.length > 0
          ? Number((matchedExpectationCount / stepsWithExpectation.length).toFixed(4))
          : 0,
      verifiedDownstreamEffectRate:
        stepsWithDownstream.length > 0
          ? Number((verifiedDownstreamCount / stepsWithDownstream.length).toFixed(4))
          : 1,
      stepDurationLatency: computeLatencyStats(stepDurations),
      httpResponseLatency: computeLatencyStats(httpLatencies),
      roundTripFidelityPassed: fidelityErrors.length === 0,
      fidelityErrorsCount: fidelityErrors.length
    },
    fidelityErrors,
    scenarioBreakdown,
    representativeEvidence: {
      successes: steps
        .filter((s) => s.captureStatus === "complete" && s.observed.matchedExpected === true)
        .slice(0, 5)
        .map((s) => ({
          attemptId: s.attemptId,
          stepId: s.stepId,
          scenarioId: s.scenarioId,
          source: s.source,
          outcome: s.observed.outcome,
          ticketId: s.correlations.ticketId
        })),
      failuresOrAmbiguous: steps
        .filter((s) => s.captureStatus !== "complete" || s.observed.matchedExpected === false || s.ambiguity !== null)
        .slice(0, 5)
        .map((s) => ({
          attemptId: s.attemptId,
          stepId: s.stepId,
          scenarioId: s.scenarioId,
          captureStatus: s.captureStatus,
          reason: s.captureReason,
          ambiguity: s.ambiguity
        }))
    }
  };

  fs.writeFileSync(path.join(runDir, "qualification-report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");

  const md = [
    `# Qualification & Evaluation Readiness Report: ${report.runId}`,
    ``,
    `- **Generated:** ${report.generatedAt}`,
    `- **Round-Trip Fidelity:** ${report.summary.roundTripFidelityPassed ? "PASS" : "FAIL"} (${report.summary.fidelityErrorsCount} errors)`,
    `- **Sessions:** ${report.summary.sessionsCompleted}/${report.summary.sessionsStarted} completed (${report.summary.sessionsFailed} failed, planned ${report.summary.sessionsPlanned})`,
    `- **Distinct Scenarios Covered:** ${report.summary.distinctScenarioCoverage}/${report.summary.totalScenarioCatalogSize} (${report.summary.distinctVariationCount} variations)`,
    `- **Steps:** ${report.summary.stepsDeduplicated} deduplicated (${report.summary.duplicateStepsDropped} duplicate steps dropped, ${report.summary.duplicateSessionsDropped} duplicate sessions dropped)`,
    `- **Capture Completeness:** ${(report.summary.captureCompletenessRate * 100).toFixed(2)}%`,
    `- **Ambiguous Outcomes:** ${report.summary.ambiguousOutcomesCount}`,
    `- **Transport Success Rate:** ${(report.summary.transportSuccessRate * 100).toFixed(2)}%`,
    `- **Expected Behavior Match Rate:** ${(report.summary.expectedBehaviorMatchRate * 100).toFixed(2)}%`,
    `- **Verified Downstream Effect Rate:** ${(report.summary.verifiedDownstreamEffectRate * 100).toFixed(2)}%`,
    `- **Step Latency (ms):** p50=${report.summary.stepDurationLatency.p50Ms}, p95=${report.summary.stepDurationLatency.p95Ms}, p99=${report.summary.stepDurationLatency.p99Ms}`,
    ``
  ].join("\n");
  fs.writeFileSync(path.join(runDir, "qualification-report.md"), md, "utf8");

  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  let runDir = "";
  const dirIdx = args.indexOf("--run-dir");
  const idIdx = args.indexOf("--run-id");
  if (dirIdx !== -1 && args[dirIdx + 1]) {
    runDir = args[dirIdx + 1];
  } else if (idIdx !== -1 && args[idIdx + 1]) {
    runDir = path.join("artifacts/runs", args[idIdx + 1]);
  }
  if (!runDir) {
    console.error("Usage: tsx harness/importer.ts --run-dir <path> | --run-id <runId>");
    process.exit(1);
  }
  const report = importAndValidateRun(runDir);
  console.log(JSON.stringify(report, null, 2));
}

