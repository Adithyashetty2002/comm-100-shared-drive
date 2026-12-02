import { Pool } from "pg";
import { requireEnvInt, requireEnvValue } from "../src/db/env.js";
import { closeDb, getPool, initDb } from "../src/db/postgres.js";

async function clearAllDatabaseTables(): Promise<void> {
  await initDb();
  const pool = getPool();
  await pool.query("TRUNCATE TABLE it_case_history, it_cases, tool_calls, chat_sessions RESTART IDENTITY CASCADE");
  await pool.query("ALTER SEQUENCE it_case_seq RESTART WITH 1001");
  await closeDb();

  const host = requireEnvValue("SHARED_DRIVE_HOST");
  const port = requireEnvInt("SHARED_DRIVE_PORT");
  const database = requireEnvValue("SHARED_DRIVE_DB");
  const user = requireEnvValue("SHARED_DRIVE_USER");
  const password = requireEnvValue("SHARED_DRIVE_PASSWORD");

  const eventsPool = new Pool({ host, port, database, user, password, connectionTimeoutMillis: 3000 });
  try {
    await eventsPool.query("TRUNCATE TABLE events RESTART IDENTITY");
  } finally {
    await eventsPool.end();
  }

  console.log("Cleared chat_sessions, tool_calls, it_cases, it_case_history, events and reset it_case_seq to 1001.");
}

clearAllDatabaseTables().catch((err) => {
  console.error("[clearDb] Error:", err?.message || err);
  process.exit(1);
});
