import { Pool } from "pg";
import { requireEnvInt, requireEnvValue } from "./env.js";

export interface EventLogInput {
  service?: string;
  eventType: string;
  verdict?: string;
  userId?: string;
  chatId?: string;
  requestId?: string;
  latencyMs?: number;
  metadata?: Record<string, unknown>;
}

let eventsPool: Pool | null = null;
let eventsDbReady = false;
let configuredServiceName = "";

export function isEventsDbReady(): boolean {
  return eventsDbReady && eventsPool !== null;
}

/** Initialize the isolated PostgreSQL pool for shared_drive_db.events; fails fast on missing env or connection error outside NODE_ENV=test. */
export async function initEventsDb(): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return false;
  const host = requireEnvValue("SHARED_DRIVE_HOST");
  const port = requireEnvInt("SHARED_DRIVE_PORT");
  const database = requireEnvValue("SHARED_DRIVE_DB");
  const user = requireEnvValue("SHARED_DRIVE_USER");
  const password = requireEnvValue("SHARED_DRIVE_PASSWORD");
  configuredServiceName = requireEnvValue("EVENTS_SERVICE_NAME");

  try {
    eventsPool = new Pool({
      host,
      port,
      database,
      user,
      password,
      max: 5,
      connectionTimeoutMillis: 2000,
      idleTimeoutMillis: 30000,
      statement_timeout: 2000
    });
    eventsPool.on("error", (err) => {
      console.error("[EventsDB] Idle pool error:", err?.message || err);
    });
    await eventsPool.query("SELECT 1");
    eventsDbReady = true;
    console.log(`[EventsDB] Connected to ${host}:${port}/${database} (events).`);
    return true;
  } catch (err: any) {
    console.error("[EventsDB] Failed to initialize:", err?.message || err);
    await eventsPool?.end().catch(() => {});
    eventsPool = null;
    eventsDbReady = false;
    throw err;
  }
}

/** Insert a single row into public.events; returns inserted id or null when disabled in test mode. */
export async function insertEventRow(input: EventLogInput): Promise<number | null> {
  if (!isEventsDbReady() || !eventsPool) return null;
  const res = await eventsPool.query<{ id: string }>(
    `INSERT INTO events (service, event_type, verdict, user_id, chat_id, request_id, latency_ms, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
     RETURNING id`,
    [
      input.service || configuredServiceName,
      input.eventType,
      input.verdict ?? "",
      input.userId ?? "",
      input.chatId ?? "",
      input.requestId ?? "",
      Number.isFinite(input.latencyMs) ? Number(input.latencyMs) : 0,
      JSON.stringify(input.metadata ?? {})
    ]
  );
  return res.rows[0] ? Number(res.rows[0].id) : null;
}

/** Fire-and-forget event logger; never throws or delays HTTP responses. */
export function logEvent(input: EventLogInput): void {
  if (!isEventsDbReady()) return;
  insertEventRow(input).catch((err: any) => {
    console.error("[EventsDB] insertEventRow error:", err?.message || err);
  });
}

export async function closeEventsDb(): Promise<void> {
  if (!eventsPool) return;
  const poolToClose = eventsPool;
  eventsPool = null;
  eventsDbReady = false;
  await poolToClose.end().catch(() => {});
}

/** Delete synthetic harness events strictly matching a `harness-*` chat_id prefix. */
export async function deleteEventRowsByChatPrefix(prefix: string): Promise<number> {
  if (!/^harness-[a-zA-Z0-9_-]{1,64}$/.test(prefix)) {
    throw new Error("Cleanup prefix must match /^harness-[a-zA-Z0-9_-]{1,64}$/");
  }
  if (!isEventsDbReady() || !eventsPool) return 0;
  const escaped = prefix.replace(/[\\%_]/g, (ch) => `\\${ch}`);
  const res = await eventsPool.query(
    `DELETE FROM events WHERE chat_id LIKE $1 ESCAPE '\\'`,
    [`${escaped}%`]
  );
  return res.rowCount || 0;
}

/** Truncate remote events telemetry table. */
export async function truncateEventsTable(): Promise<void> {
  if (!isEventsDbReady() || !eventsPool) return;
  await eventsPool.query("TRUNCATE TABLE events RESTART IDENTITY");
}
