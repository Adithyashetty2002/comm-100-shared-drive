import fs from "node:fs";
import path from "node:path";

/** Read an environment variable from process.env or the workspace .env file. */
export function readEnvValue(key: string): string | undefined {
  const direct = process.env[key];
  if (direct !== undefined && direct !== "") return direct;
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return undefined;
  const lines = fs.readFileSync(envPath, "utf-8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx !== -1 && trimmed.slice(0, idx).trim() === key) {
      const val = trimmed.slice(idx + 1).trim();
      return val === "" ? undefined : val;
    }
  }
  return undefined;
}

/** Require a non-empty environment variable (from process.env or .env); throws if missing. */
export function requireEnvValue(key: string): string {
  const val = readEnvValue(key);
  if (val === undefined || val.trim() === "") {
    throw new Error(`Missing required environment variable: ${key}. Define it in .env.`);
  }
  return val.trim();
}

/** Require a finite integer environment variable; throws if missing or invalid. */
export function requireEnvInt(key: string): number {
  const raw = requireEnvValue(key);
  const num = Number(raw);
  if (!Number.isInteger(num)) {
    throw new Error(`Invalid integer environment variable ${key}: "${raw}"`);
  }
  return num;
}

/** Require a finite numeric environment variable; throws if missing or invalid. */
export function requireEnvNumber(key: string): number {
  const raw = requireEnvValue(key);
  const num = Number(raw);
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid numeric environment variable ${key}: "${raw}"`);
  }
  return num;
}

/** Require a boolean ("true" | "false") environment variable; throws if missing or invalid. */
export function requireEnvBool(key: string): boolean {
  const raw = requireEnvValue(key).toLowerCase();
  if (raw === "true") return true;
  if (raw === "false") return false;
  throw new Error(`Invalid boolean environment variable ${key}: "${raw}" (expected true or false)`);
}
