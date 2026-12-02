export const HARNESS_SCHEMA_VERSION = "1.0.0";

export type CaptureStatus =
  | "complete"
  | "partial"
  | "timed_out"
  | "no_response"
  | "failed";

export type CorrelationKind = "observed" | "inferred";

export type StepSource =
  | "browser:/form/request"
  | "browser:/dashboard"
  | "browser:comm100-preview"
  | "webhook:/api/diagnose"
  | "webhook:/api/resolve"
  | "webhook:/api/comm100-webhook"
  | "api:/api/cases"
  | "browser:custom";

export interface VisibleControlSnapshot {
  selector: string;
  role: string;
  text: string;
  enabled: boolean;
  visible: boolean;
}

export interface StateChangeRecord {
  target: string;
  before: string | null;
  after: string | null;
}

export interface HttpBoundaryEvidence {
  method: string;
  url: string;
  status: number | null;
  durationMs: number | null;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
  requestBody: unknown;
  responseBody: unknown;
  boundary: "browser_network" | "api_client";
}

export interface DownstreamEffectRecord {
  system: string;
  action: string;
  status: "proposed" | "confirmed" | "ambiguous" | "not_triggered";
  verified: boolean;
  receipt: Record<string, unknown> | null;
  verificationSource: string | null;
}

export interface StepCorrelation {
  chatId: string | null;
  visitorId: string | null;
  requestIds: string[];
  toolCallIds: string[];
  ticketId: string | null;
  kind: CorrelationKind;
  notes: string | null;
}

export interface TimeoutAmbiguity {
  mayHaveTakenEffect: boolean;
  reason: string | null;
  verificationAttempted: boolean;
  verifiedOutcome: string | null;
}

export interface StepActionRecord {
  type:
    | "navigate"
    | "fill_email"
    | "select_option"
    | "fill_text"
    | "submit_form"
    | "cancel_form"
    | "webhook_call"
    | "dashboard_filter"
    | "dashboard_select_session"
    | "dashboard_select_tab"
    | "dashboard_update_ticket"
    | "verify_state";
  target: string;
  input: unknown;
  rawInputLabel: string | null;
}

export interface RenderedOutputRecord {
  rawText: string | null;
  structured: Record<string, unknown> | null;
  screenshots: string[];
  tracePath: string | null;
}

export interface ExpectedOutcomeSpec {
  description: string;
  expectedVerdict: string | null;
  expectedOutcome: string | null;
  expectedControls: string[];
  permittedSideEffects: string[];
}

export interface ObservedOutcomeRecord {
  verdict: string | null;
  outcome: string | null;
  matchedExpected: boolean | null;
  summary: string | null;
  rawErrors: string[];
}

export interface StepEvidenceRecord {
  schemaVersion: string;
  runId: string;
  scenarioId: string;
  variationId: string;
  attemptId: string;
  sessionId: string;
  stepIndex: number;
  stepId: string;
  environment: string;
  source: StepSource;
  action: StepActionRecord;
  renderedOutput: RenderedOutputRecord;
  visibleControls: VisibleControlSnapshot[];
  stateChanges: StateChangeRecord[];
  correlations: StepCorrelation;
  httpEvidence: HttpBoundaryEvidence[];
  downstreamEffects: DownstreamEffectRecord[];
  captureStatus: CaptureStatus;
  captureReason: string | null;
  ambiguity: TimeoutAmbiguity | null;
  timings: {
    startedAt: string;
    finishedAt: string;
    durationMs: number;
    responseLatencyMs: number | null;
  };
  expected: ExpectedOutcomeSpec;
  observed: ObservedOutcomeRecord;
  evaluatorOutput: Record<string, unknown> | null;
  redactionsApplied: string[];
}

export interface SessionRecord {
  schemaVersion: string;
  runId: string;
  scenarioId: string;
  variationId: string;
  attemptId: string;
  previousAttemptId: string | null;
  sessionId: string;
  chatId: string;
  environment: string;
  source: string;
  persona: {
    email: string;
    displayName: string;
    department: string;
    groups: string[];
  };
  status: "completed" | "failed" | "timed_out" | "aborted";
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  stepCount: number;
  completedStepCount: number;
  ticketId: string | null;
  outcome: string | null;
  videoPath?: string | null;
  error: string | null;
}

export interface HarnessConfig {
  environment: string;
  targetUrl: string;
  chromeExecutablePath: string;
  headed: boolean;
  seed: number;
  sessions: number;
  concurrency: number;
  paceMs: number;
  stepTimeoutMs: number;
  sessionTimeoutMs: number;
  runBudgetMs: number;
  maxErrorRate: number;
  maxThrottleCount: number;
  artifactsDir: string;
  scenariosFile: string;
  scenarioFilter: string[];
  captureScreenshots: boolean;
  captureTraces: boolean;
  recordVideo?: boolean;
  cleanup: boolean;
  allowLiveWrites: boolean;
  confirmScale: boolean;
  resumeRunId: string | null;
}

export interface RunManifest {
  schemaVersion: string;
  runId: string;
  environment: string;
  targetUrl: string;
  seed: number;
  startedAt: string;
  finishedAt: string | null;
  status:
    | "running"
    | "completed"
    | "stopped_budget"
    | "stopped_error_threshold"
    | "stopped_throttle"
    | "interrupted"
    | "failed";
  stopReason: string | null;
  resumedFromRunId: string | null;
  config: Omit<HarnessConfig, "chromeExecutablePath"> & { chromeExecutablePath: string };
  summaryStats: {
    sessionsPlanned: number;
    sessionsStarted: number;
    sessionsCompleted: number;
    sessionsFailed: number;
    stepsAttempted: number;
    stepsCaptured: number;
    distinctScenarios: number;
    totalVariations: number;
  };
}

