import fs from "node:fs";
import path from "node:path";

export interface ScenarioStepSpec {
  kind:
    | "form_lookup"
    | "form_submit"
    | "form_missing_info_recovery"
    | "form_cancel"
    | "form_persona_switch"
    | "webhook_diagnose"
    | "webhook_resolve"
    | "webhook_resolve_idempotent"
    | "webhook_chat_ended"
    | "webhook_chat_ended_cancelled"
    | "dashboard_verify"
    | "dashboard_ticket_lifecycle";
  expectedOutcome: string;
  expectedVerdict?: string;
  choice?: string;
  navFilter?: string;
  inspectTabs?: string[];
  transitions?: Array<"IN_PROGRESS" | "RESOLVED" | "CLOSED">;
  verifyTerminalLock?: boolean;
  expectODriveAlert?: boolean;
  customFolder?: string;
  initialEmail?: string;
  switchedEmail?: string;
}

export interface ScenarioFixture {
  scenarioId: string;
  version: string;
  category: string;
  title: string;
  userGoal: string;
  persona: {
    email: string;
    displayName: string;
    department: string;
    groups: string[];
  };
  startingState: Record<string, unknown>;
  steps: ScenarioStepSpec[];
  requiredChecks: string[];
  evidenceSources: string[];
  permittedSideEffects: string[];
  testData: {
    drive: string;
    folder: string;
    customFolder?: string;
    operation: string;
    symptom: string;
    descriptionPool: string[];
  };
  cleanupPolicy: string;
}

export interface ScenarioSuiteFile {
  schemaVersion: string;
  suiteName: string;
  scenarios: ScenarioFixture[];
}

export interface PlannedAttempt {
  attemptIndex: number;
  attemptId: string;
  scenarioId: string;
  variationId: string;
  category: string;
  version: string;
  persona: ScenarioFixture["persona"];
  drive: string;
  folder: string;
  customFolder?: string;
  operation: string;
  symptom: string;
  description: string;
  steps: ScenarioStepSpec[];
  permittedSideEffects: string[];
  cleanupPolicy: string;
}

/** Deterministic PRNG (mulberry32) for reproducible seeded scenario expansion. */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function loadScenarioSuite(scenariosFile: string): ScenarioSuiteFile {
  const absPath = path.resolve(scenariosFile);
  const raw = fs.readFileSync(absPath, "utf8");
  const parsed = JSON.parse(raw) as ScenarioSuiteFile;
  if (!parsed || !Array.isArray(parsed.scenarios) || parsed.scenarios.length === 0) {
    throw new Error(`Invalid or empty scenarios file: ${absPath}`);
  }
  return parsed;
}

const SYMPTOM_VARIATIONS = [
  "Access Denied",
  "Folder Not Visible",
  "Cannot Open",
  "Cannot Save or Edit",
  "Other"
];

export function generateScenarioPlan(options: {
  suite: ScenarioSuiteFile;
  sessions: number;
  seed: number;
  scenarioFilter?: string[];
}): PlannedAttempt[] {
  const rng = createSeededRng(options.seed);
  const filterSet = new Set((options.scenarioFilter || []).map((s) => s.trim().toLowerCase()).filter(Boolean));
  const eligible =
    filterSet.size > 0
      ? options.suite.scenarios.filter(
          (s) => filterSet.has(s.scenarioId.toLowerCase()) || filterSet.has(s.category.toLowerCase())
        )
      : options.suite.scenarios;

  if (eligible.length === 0) {
    throw new Error(`No scenarios matched filter: ${Array.from(filterSet).join(", ")}`);
  }

  const plan: PlannedAttempt[] = [];
  for (let i = 0; i < options.sessions; i += 1) {
    // Round-robin base coverage first so small batches maximize distinct scenario coverage,
    // then apply seeded variation on phrasing, symptom variants, and ordering.
    const scenario = eligible[i % eligible.length];
    const descPool = scenario.testData.descriptionPool;
    const descIdx = Math.floor(rng() * descPool.length);
    const baseDesc = descPool[descIdx] || "Shared drive access check.";
    const cycleNum = Math.floor(i / eligible.length);
    const variationTag = `seed${options.seed}-c${cycleNum}-v${descIdx}`;

    const symptom =
      cycleNum > 0 && scenario.category !== "cancellation" && rng() > 0.5
        ? SYMPTOM_VARIATIONS[Math.floor(rng() * SYMPTOM_VARIATIONS.length)]
        : scenario.testData.symptom;

    const description = cycleNum === 0 ? baseDesc : `${baseDesc} [var:${variationTag}]`;
    const attemptIndex = i + 1;
    const attemptId = `att_${String(attemptIndex).padStart(4, "0")}`;
    const variationId = `${scenario.scenarioId.toLowerCase()}_c${cycleNum}_d${descIdx}_s${SYMPTOM_VARIATIONS.indexOf(symptom)}`;

    plan.push({
      attemptIndex,
      attemptId,
      scenarioId: scenario.scenarioId,
      variationId,
      category: scenario.category,
      version: scenario.version,
      persona: scenario.persona,
      drive: scenario.testData.drive,
      folder: scenario.testData.folder,
      customFolder: scenario.testData.customFolder,
      operation: scenario.testData.operation,
      symptom,
      description,
      steps: scenario.steps,
      permittedSideEffects: scenario.permittedSideEffects,
      cleanupPolicy: scenario.cleanupPolicy
    });
  }

  return plan;
}

