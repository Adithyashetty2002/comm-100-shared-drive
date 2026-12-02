import fs from "node:fs";
import path from "node:path";
import type { HarnessConfig } from "./schema.js";
import { runHarness } from "./runner.js";
import { runComm100PreviewHarness } from "./comm100PreviewDriver.js";
import { readEnvHarnessConfig } from "./uiController.js";
import { requireEnvInt, requireEnvValue } from "../src/db/env.js";

function loadBaseConfig(configPath: string): HarnessConfig {
  const abs = path.resolve(configPath);
  const raw = fs.readFileSync(abs, "utf8");
  return JSON.parse(raw) as HarnessConfig;
}

function parseArgs(argv: string[]): {
  config: HarnessConfig;
  runImport: boolean;
  comm100Preview: boolean;
  previewUrl: string;
  slowMoMs: number;
} {
  const idxCfg = argv.indexOf("--config");
  const config: HarnessConfig =
    idxCfg !== -1 && argv[idxCfg + 1]
      ? { ...loadBaseConfig(argv[idxCfg + 1]), resumeRunId: null }
      : readEnvHarnessConfig();

  let runImport = false;
  let comm100Preview = false;
  let previewUrl = requireEnvValue("COMM100_PREVIEW_URL");
  let slowMoMs = requireEnvInt("HARNESS_SLOW_MO_MS");
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    switch (arg) {
      case "--comm100-preview":
        comm100Preview = true;
        break;
      case "--preview-url":
        previewUrl = next;
        i += 1;
        break;
      case "--slow-mo":
        slowMoMs = Number(next);
        i += 1;
        break;
      case "--config":
        i += 1;
        break;
      case "--target-url":
        config.targetUrl = next;
        i += 1;
        break;
      case "--environment":
        config.environment = next;
        i += 1;
        break;
      case "--chrome":
        config.chromeExecutablePath = next;
        i += 1;
        break;
      case "--headed":
        config.headed = true;
        break;
      case "--headless":
        config.headed = false;
        break;
      case "--seed":
        config.seed = Number(next);
        i += 1;
        break;
      case "--sessions":
        config.sessions = Number(next);
        i += 1;
        break;
      case "--concurrency":
        config.concurrency = Number(next);
        i += 1;
        break;
      case "--pace-ms":
        config.paceMs = Number(next);
        i += 1;
        break;
      case "--step-timeout-ms":
        config.stepTimeoutMs = Number(next);
        i += 1;
        break;
      case "--session-timeout-ms":
        config.sessionTimeoutMs = Number(next);
        i += 1;
        break;
      case "--run-budget-ms":
        config.runBudgetMs = Number(next);
        i += 1;
        break;
      case "--max-error-rate":
        config.maxErrorRate = Number(next);
        i += 1;
        break;
      case "--max-throttle-count":
        config.maxThrottleCount = Number(next);
        i += 1;
        break;
      case "--artifacts-dir":
        config.artifactsDir = next;
        i += 1;
        break;
      case "--scenarios":
        config.scenariosFile = next;
        i += 1;
        break;
      case "--scenario":
        config.scenarioFilter = next.split(",").map((s) => s.trim()).filter(Boolean);
        i += 1;
        break;
      case "--screenshots":
        config.captureScreenshots = true;
        break;
      case "--no-screenshots":
        config.captureScreenshots = false;
        break;
      case "--traces":
        config.captureTraces = true;
        break;
      case "--record-video":
        config.recordVideo = true;
        break;
      case "--no-record-video":
        config.recordVideo = false;
        break;
      case "--cleanup":
        config.cleanup = true;
        break;
      case "--no-cleanup":
        config.cleanup = false;
        break;
      case "--allow-live-writes":
        config.allowLiveWrites = true;
        break;
      case "--confirm-scale":
        config.confirmScale = true;
        break;
      case "--resume":
        config.resumeRunId = next;
        i += 1;
        break;
      case "--import":
        runImport = true;
        break;
      default:
        break;
    }
  }

  return { config, runImport, comm100Preview, previewUrl, slowMoMs };
}

async function main() {
  const { config, runImport, comm100Preview, previewUrl, slowMoMs } = parseArgs(process.argv.slice(2));
  const { manifest, runDir, cleanupResult } = comm100Preview
    ? { ...(await runComm100PreviewHarness(config, previewUrl, slowMoMs)), cleanupResult: null }
    : await runHarness(config);

  console.log(
    JSON.stringify(
      {
        runId: manifest.runId,
        status: manifest.status,
        stopReason: manifest.stopReason,
        runDir,
        summaryStats: manifest.summaryStats,
        cleanupResult
      },
      null,
      2
    )
  );

  if (runImport) {
    const { importAndValidateRun } = await import("./importer.js");
    const report = importAndValidateRun(runDir);
    console.log("IMPORT REPORT:", JSON.stringify(report.summary, null, 2));
  }

  if (manifest.status === "failed" || manifest.summaryStats.sessionsFailed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("[Harness Fatal]", err?.message || err);
  process.exit(1);
});

