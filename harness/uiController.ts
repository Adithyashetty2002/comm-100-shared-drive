import fs from "node:fs";
import path from "node:path";
import { spawn, type ChildProcess } from "node:child_process";
import type { HarnessConfig, RunManifest, SessionRecord, StepEvidenceRecord } from "./schema.js";
import { loadScenarioSuite } from "./scenarioGenerator.js";
import { importAndValidateRun } from "./importer.js";
import { requireEnvBool, requireEnvInt, requireEnvNumber, requireEnvValue } from "../src/db/env.js";

export interface PlaywrightUiConfig extends HarnessConfig {
  mode: "comm100-preview-headed" | "comm100-preview-headless" | "local-harness";
  previewUrl: string;
  slowMoMs: number;
  stopAfterErrors: number;
}

export interface SimulationRunSummary {
  runId: string;
  mode: string;
  status: string;
  sessionsCompleted: number;
  sessionsPlanned: number;
  stepsCaptured: number;
  stepsAttempted: number;
  ambiguousCount: number;
  startedAt: string;
  videos: string[];
  hasReport: boolean;
  hasJsonl: boolean;
}

const LOCAL_CONFIG_PATH = path.resolve("harness.config.local.json");

export function readEnvHarnessConfig(): HarnessConfig {
  return {
    environment: requireEnvValue("HARNESS_ENVIRONMENT"),
    targetUrl: requireEnvValue("BACKEND_TARGET_URL"),
    chromeExecutablePath: requireEnvValue("CHROME_EXECUTABLE_PATH"),
    headed: requireEnvBool("HARNESS_HEADED"),
    seed: requireEnvInt("HARNESS_SEED"),
    sessions: requireEnvInt("HARNESS_SESSIONS"),
    concurrency: requireEnvInt("HARNESS_CONCURRENCY"),
    paceMs: requireEnvInt("HARNESS_PACE_MS"),
    stepTimeoutMs: requireEnvInt("HARNESS_STEP_TIMEOUT_MS"),
    sessionTimeoutMs: requireEnvInt("HARNESS_SESSION_TIMEOUT_MS"),
    runBudgetMs: requireEnvInt("HARNESS_RUN_BUDGET_MS"),
    maxErrorRate: requireEnvNumber("HARNESS_MAX_ERROR_RATE"),
    maxThrottleCount: requireEnvInt("HARNESS_MAX_THROTTLE_COUNT"),
    artifactsDir: requireEnvValue("HARNESS_ARTIFACTS_DIR"),
    scenariosFile: requireEnvValue("HARNESS_SCENARIOS_FILE"),
    scenarioFilter: [],
    captureScreenshots: requireEnvBool("HARNESS_CAPTURE_SCREENSHOTS"),
    captureTraces: requireEnvBool("HARNESS_CAPTURE_TRACES"),
    recordVideo: requireEnvBool("HARNESS_RECORD_VIDEO"),
    cleanup: requireEnvBool("HARNESS_CLEANUP"),
    allowLiveWrites: requireEnvBool("HARNESS_ALLOW_LIVE_WRITES"),
    confirmScale: requireEnvBool("HARNESS_CONFIRM_SCALE"),
    resumeRunId: null
  };
}

let activeChild: ChildProcess | null = null;
let activeMeta: {
  runStartedAt: string;
  mode: string;
  sessions: number;
  pid: number | undefined;
  logs: string[];
} | null = null;

export function readPlaywrightUiConfig(): PlaywrightUiConfig {
  const base = readEnvHarnessConfig();
  const modeRaw = requireEnvValue("HARNESS_MODE");
  const mode: PlaywrightUiConfig["mode"] =
    modeRaw === "comm100-preview-headless" || modeRaw === "local-harness" || modeRaw === "comm100-preview-headed"
      ? modeRaw
      : (() => {
          throw new Error(`Invalid HARNESS_MODE in .env: "${modeRaw}"`);
        })();

  const saved = fs.existsSync(LOCAL_CONFIG_PATH)
    ? (JSON.parse(fs.readFileSync(LOCAL_CONFIG_PATH, "utf8")) as Partial<PlaywrightUiConfig>)
    : {};

  return {
    ...base,
    mode,
    previewUrl: requireEnvValue("COMM100_PREVIEW_URL"),
    slowMoMs: requireEnvInt("HARNESS_SLOW_MO_MS"),
    stopAfterErrors: requireEnvInt("HARNESS_STOP_AFTER_ERRORS"),
    ...saved
  };
}

export function savePlaywrightUiConfig(input: Partial<PlaywrightUiConfig>): PlaywrightUiConfig {
  const current = readPlaywrightUiConfig();
  const sessions = Math.max(1, Math.min(5000, Math.floor(Number(input.sessions ?? current.sessions))));
  const concurrency = Math.max(1, Math.min(4, Math.floor(Number(input.concurrency ?? current.concurrency))));
  const slowMoMs = Math.max(0, Math.min(2000, Math.floor(Number(input.slowMoMs ?? current.slowMoMs))));
  const paceMs = Math.max(0, Math.min(30000, Math.floor(Number(input.paceMs ?? current.paceMs))));
  const seed = Math.max(1, Math.floor(Number(input.seed ?? current.seed)));
  const stopAfterErrors = Math.max(1, Math.min(100, Math.floor(Number(input.stopAfterErrors ?? current.stopAfterErrors))));
  const stepTimeoutMs = Math.max(3000, Math.min(120000, Math.floor(Number(input.stepTimeoutMs ?? current.stepTimeoutMs))));
  const sessionTimeoutMs = Math.max(10000, Math.min(300000, Math.floor(Number(input.sessionTimeoutMs ?? current.sessionTimeoutMs))));
  const runBudgetMs = Math.max(30000, Math.min(7200000, Math.floor(Number(input.runBudgetMs ?? current.runBudgetMs))));

  const mode =
    input.mode === "comm100-preview-headless" || input.mode === "local-harness" || input.mode === "comm100-preview-headed"
      ? input.mode
      : current.mode;

  const updated: PlaywrightUiConfig = {
    ...current,
    mode,
    headed: mode !== "comm100-preview-headless" && Boolean(input.headed ?? (mode === "comm100-preview-headed")),
    targetUrl: String(input.targetUrl ?? current.targetUrl).trim(),
    previewUrl: String(input.previewUrl ?? current.previewUrl).trim(),
    chromeExecutablePath: String(input.chromeExecutablePath ?? current.chromeExecutablePath).trim(),
    sessions,
    concurrency,
    slowMoMs,
    paceMs,
    seed,
    stopAfterErrors,
    maxErrorRate: Math.min(1, Math.max(0.05, stopAfterErrors / Math.max(1, sessions))),
    stepTimeoutMs,
    sessionTimeoutMs,
    runBudgetMs,
    scenarioFilter: Array.isArray(input.scenarioFilter)
      ? input.scenarioFilter.map((s) => String(s).trim()).filter(Boolean)
      : current.scenarioFilter,
    captureScreenshots: Boolean(input.captureScreenshots ?? current.captureScreenshots),
    captureTraces: Boolean(input.captureTraces ?? current.captureTraces),
    recordVideo: Boolean(input.recordVideo ?? current.recordVideo),
    cleanup: Boolean(input.cleanup ?? (mode === "local-harness")),
    allowLiveWrites: Boolean(input.allowLiveWrites ?? true),
    confirmScale: Boolean(input.confirmScale ?? false)
  };

  fs.writeFileSync(LOCAL_CONFIG_PATH, JSON.stringify(updated, null, 2) + "\n", "utf8");
  return updated;
}

function readJsonlCount<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  return fs
    .readFileSync(filePath, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l) as T;
      } catch {
        return null;
      }
    })
    .filter((x): x is T => x !== null);
}

export function listSimulationRuns(artifactsDirInput: string): SimulationRunSummary[] {
  const artifactsRoot = path.resolve(artifactsDirInput);
  if (!fs.existsSync(artifactsRoot)) return [];

  const dirs = fs
    .readdirSync(artifactsRoot, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();

  const results: SimulationRunSummary[] = [];
  for (const runId of dirs.slice(0, 40)) {
    const runDir = path.join(artifactsRoot, runId);
    const manifestPath = path.join(runDir, "manifest.json");
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as RunManifest;
      const sessions = readJsonlCount<SessionRecord>(path.join(runDir, "sessions.jsonl"));
      const steps = readJsonlCount<StepEvidenceRecord>(path.join(runDir, "steps.jsonl"));
      const videosDir = path.join(runDir, "videos");
      const videos = fs.existsSync(videosDir)
        ? fs.readdirSync(videosDir).filter((f) => f.endsWith(".webm")).sort()
        : [];
      const ambiguousCount = steps.filter((s) => s.ambiguity !== null).length;
      const completed = sessions.filter((s) => s.status === "completed").length || manifest.summaryStats?.sessionsCompleted || 0;
      const modeLabel =
        manifest.environment === "comm100-preview-live"
          ? "Live Comm100"
          : "Local Harness";
      const hasFailed = sessions.some((s) => s.status !== "completed");
      const statusLabel =
        manifest.status === "running" && !activeChild
          ? "ABORTED"
          : manifest.status === "completed" && hasFailed
          ? "PARTIAL"
          : manifest.status.toUpperCase();

      results.push({
        runId: manifest.runId || runId,
        mode: modeLabel,
        status: statusLabel,
        sessionsCompleted: completed,
        sessionsPlanned: manifest.summaryStats?.sessionsPlanned || 0,
        stepsCaptured: steps.length || manifest.summaryStats?.stepsCaptured || 0,
        stepsAttempted: manifest.summaryStats?.stepsAttempted || steps.length || 0,
        ambiguousCount,
        startedAt: manifest.startedAt,
        videos,
        hasReport: fs.existsSync(path.join(runDir, "qualification-report.json")),
        hasJsonl: fs.existsSync(path.join(runDir, "steps.jsonl"))
      });
    } catch {
      // skip malformed directory
    }
  }
  return results;
}

export function getPlaywrightUiState() {
  const config = readPlaywrightUiConfig();
  const suite = loadScenarioSuite(config.scenariosFile);
  return {
    config,
    scenarios: suite.scenarios.map((s) => ({
      scenarioId: s.scenarioId,
      category: s.category,
      title: s.title
    })),
    activeRun: activeChild && activeMeta ? { running: true, ...activeMeta } : { running: false },
    runs: listSimulationRuns(config.artifactsDir)
  };
}

export function startPlaywrightRun(input: Partial<PlaywrightUiConfig> & { resumeRunId?: string | null }) {
  if (activeChild) {
    throw new Error("A Playwright run is already active. Stop it before starting a new one.");
  }
  const cfg = savePlaywrightUiConfig(input);
  if (cfg.sessions > 100 && !cfg.confirmScale) {
    throw new Error("Sessions > 100 requires Confirm Scale (>100) to be checked.");
  }

  const tsxBin = path.resolve("node_modules/.bin/tsx");
  const args: string[] = [
    "harness/cli.ts",
    "--sessions", String(cfg.sessions),
    "--concurrency", String(cfg.concurrency),
    "--seed", String(cfg.seed),
    "--pace-ms", String(cfg.paceMs),
    "--step-timeout-ms", String(cfg.stepTimeoutMs),
    "--session-timeout-ms", String(cfg.sessionTimeoutMs),
    "--run-budget-ms", String(cfg.runBudgetMs),
    "--max-error-rate", String(cfg.maxErrorRate),
    "--slow-mo", String(cfg.slowMoMs),
    "--target-url", cfg.targetUrl,
    "--import"
  ];

  if (cfg.mode !== "local-harness") {
    args.push("--comm100-preview", "--preview-url", cfg.previewUrl);
  }
  args.push(cfg.headed ? "--headed" : "--headless");
  args.push(cfg.recordVideo ? "--record-video" : "--no-record-video");
  args.push(cfg.captureScreenshots ? "--screenshots" : "--no-screenshots");
  args.push(cfg.cleanup ? "--cleanup" : "--no-cleanup");
  if (cfg.confirmScale) args.push("--confirm-scale");
  if (cfg.scenarioFilter.length > 0) args.push("--scenario", cfg.scenarioFilter.join(","));
  if (input.resumeRunId) args.push("--resume", String(input.resumeRunId).trim());

  const child = spawn(tsxBin, args, {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DISPLAY: requireEnvValue("DISPLAY")
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  activeChild = child;
  activeMeta = {
    runStartedAt: new Date().toISOString(),
    mode: cfg.mode,
    sessions: cfg.sessions,
    pid: child.pid,
    logs: []
  };

  const pushLog = (chunk: Buffer) => {
    if (!activeMeta) return;
    const lines = chunk.toString("utf8").split("\n").filter((l) => l.trim().length > 0);
    for (const line of lines) {
      activeMeta.logs.push(line);
      if (activeMeta.logs.length > 150) activeMeta.logs.shift();
    }
  };
  child.stdout?.on("data", pushLog);
  child.stderr?.on("data", pushLog);

  child.on("exit", () => {
    activeChild = null;
    activeMeta = null;
  });

  return { started: true, pid: child.pid, config: cfg };
}

export function stopPlaywrightRun(): { stopped: boolean } {
  if (!activeChild) return { stopped: false };
  const target = activeChild;
  target.kill("SIGTERM");
  setTimeout(() => {
    if (!target.killed) {
      try {
        target.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  }, 2000);
  return { stopped: true };
}

export function resolveSafeRunFile(runId: string, subPath: string): string {
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(runId)) {
    throw new Error("Invalid runId");
  }
  const baseDir = path.resolve(requireEnvValue("HARNESS_ARTIFACTS_DIR"), runId);
  const fullPath = path.resolve(baseDir, subPath);
  if (!fullPath.startsWith(baseDir + path.sep) && fullPath !== baseDir) {
    throw new Error("Path traversal rejected");
  }
  return fullPath;
}

export function importPlaywrightRun(runId: string) {
  const runDir = resolveSafeRunFile(runId, ".");
  return importAndValidateRun(runDir);
}

