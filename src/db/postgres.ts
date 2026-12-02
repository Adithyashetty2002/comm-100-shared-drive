import { Pool } from "pg";
import { isValidCaseTransition, type CaseRecord } from "../data/caseStore.js";
import { readEnvValue, requireEnvValue } from "./env.js";

function resolveDatabaseUrl(): string {
  return requireEnvValue("DATABASE_URL");
}

let pool: Pool | null = null;
let dbReady = false;

export function isDbReady(): boolean {
  return dbReady && pool !== null;
}

export function requireDbReady(): void {
  if (!isDbReady()) {
    throw new Error("PostgreSQL is not initialized. Check DATABASE_URL and PostgreSQL service.");
  }
}

export function getPool(): Pool {
  if (!pool) throw new Error("PostgreSQL pool is not initialized");
  return pool;
}

export async function closeDb(): Promise<void> {
  if (!pool) return;
  const p = pool;
  pool = null;
  dbReady = false;
  await p.end().catch(() => {});
}

export async function initDb(): Promise<boolean> {
  if (process.env.NODE_ENV === "test") return false;
  const dbUrl = resolveDatabaseUrl();

  try {
    pool = new Pool({ connectionString: dbUrl });
    await pool.query("SELECT 1");

    await pool.query(`
      CREATE SEQUENCE IF NOT EXISTS it_case_seq START 1001;

      CREATE TABLE IF NOT EXISTS chat_sessions (
        chat_id TEXT PRIMARY KEY,
        id TEXT NOT NULL,
        source TEXT NOT NULL,
        latest_event TEXT NOT NULL,
        visitor_id TEXT,
        visitor_email TEXT,
        visitor_name TEXT,
        department TEXT,
        job_title TEXT,
        manager_email TEXT,
        security_groups JSONB DEFAULT '[]'::jsonb,
        drive TEXT,
        folder TEXT,
        operation TEXT,
        symptom TEXT,
        description TEXT,
        diagnostic_result TEXT,
        diag_explanation TEXT,
        ticket_id TEXT,
        chat_transcript TEXT,
        client_info JSONB DEFAULT '{}'::jsonb,
        tasks JSONB DEFAULT '[]'::jsonb,
        raw_payload JSONB DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS tool_calls (
        id TEXT PRIMARY KEY,
        chat_id TEXT,
        method TEXT NOT NULL,
        path TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        status_code INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        request_query JSONB,
        request_body JSONB,
        response_body JSONB,
        http_meta JSONB DEFAULT '{}'::jsonb,
        db_trace JSONB DEFAULT '[]'::jsonb,
        called_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      ALTER TABLE tool_calls ADD COLUMN IF NOT EXISTS http_meta JSONB DEFAULT '{}'::jsonb;
      ALTER TABLE tool_calls ADD COLUMN IF NOT EXISTS db_trace JSONB DEFAULT '[]'::jsonb;

      CREATE INDEX IF NOT EXISTS idx_tool_calls_chat_id ON tool_calls(chat_id);
      CREATE INDEX IF NOT EXISTS idx_tool_calls_called_at ON tool_calls(called_at DESC);

      CREATE TABLE IF NOT EXISTS it_cases (
        id TEXT PRIMARY KEY,
        chat_id TEXT,
        requester_email TEXT NOT NULL,
        drive TEXT NOT NULL,
        folder TEXT NOT NULL,
        symptom TEXT NOT NULL,
        operation TEXT NOT NULL,
        description TEXT NOT NULL,
        diagnostic_result TEXT NOT NULL,
        approval_status TEXT NOT NULL DEFAULT 'AUTO_APPROVED',
        status TEXT NOT NULL DEFAULT 'OPEN',
        assigned_team TEXT NOT NULL DEFAULT 'IT Service Desk (Tier 1)',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS it_case_history (
        id SERIAL PRIMARY KEY,
        case_id TEXT NOT NULL REFERENCES it_cases(id) ON DELETE CASCADE,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        note TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    dbReady = true;
    console.log("[Postgres] Connected and schema verified (comm100_shared_drive).");
    return true;
  } catch (err: any) {
    console.error("[Postgres] Failed to initialize:", err?.message || err);
    await pool?.end().catch(() => {});
    pool = null;
    dbReady = false;
    throw err;
  }
}

export async function upsertChatSession(entry: any): Promise<void> {
  if (!isDbReady()) return;
  await getPool().query(
    `
    INSERT INTO chat_sessions (
      chat_id, id, source, latest_event, visitor_id, visitor_email, visitor_name,
      department, job_title, manager_email, security_groups, drive, folder,
      operation, symptom, description, diagnostic_result, diag_explanation,
      ticket_id, chat_transcript, client_info, tasks, raw_payload, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8, $9, $10, $11::jsonb, $12, $13,
      $14, $15, $16, $17, $18,
      $19, $20, $21::jsonb, $22::jsonb, $23::jsonb, $24::timestamptz, $24::timestamptz
    )
    ON CONFLICT (chat_id) DO UPDATE SET
      source = EXCLUDED.source,
      latest_event = EXCLUDED.latest_event,
      visitor_id = COALESCE(NULLIF(EXCLUDED.visitor_id, 'N/A'), chat_sessions.visitor_id),
      visitor_email = COALESCE(NULLIF(EXCLUDED.visitor_email, 'N/A'), chat_sessions.visitor_email),
      visitor_name = COALESCE(NULLIF(EXCLUDED.visitor_name, 'Visitor'), chat_sessions.visitor_name),
      department = COALESCE(NULLIF(EXCLUDED.department, 'General'), chat_sessions.department),
      job_title = COALESCE(EXCLUDED.job_title, chat_sessions.job_title),
      manager_email = COALESCE(EXCLUDED.manager_email, chat_sessions.manager_email),
      security_groups = CASE WHEN jsonb_array_length(EXCLUDED.security_groups) > 0 THEN EXCLUDED.security_groups ELSE chat_sessions.security_groups END,
      drive = COALESCE(NULLIF(EXCLUDED.drive, 'N/A'), chat_sessions.drive),
      folder = COALESCE(NULLIF(EXCLUDED.folder, 'N/A'), chat_sessions.folder),
      operation = COALESCE(NULLIF(EXCLUDED.operation, 'N/A'), chat_sessions.operation),
      symptom = COALESCE(NULLIF(EXCLUDED.symptom, 'N/A'), chat_sessions.symptom),
      description = COALESCE(NULLIF(EXCLUDED.description, ''), chat_sessions.description),
      diagnostic_result = COALESCE(NULLIF(EXCLUDED.diagnostic_result, 'N/A'), chat_sessions.diagnostic_result),
      diag_explanation = COALESCE(EXCLUDED.diag_explanation, chat_sessions.diag_explanation),
      ticket_id = COALESCE(NULLIF(EXCLUDED.ticket_id, 'N/A'), chat_sessions.ticket_id),
      chat_transcript = COALESCE(EXCLUDED.chat_transcript, chat_sessions.chat_transcript),
      client_info = EXCLUDED.client_info,
      tasks = EXCLUDED.tasks,
      raw_payload = EXCLUDED.raw_payload,
      updated_at = EXCLUDED.updated_at
    `,
    [
      entry.chatId,
      entry.id,
      entry.source,
      entry.event,
      entry.visitorId,
      entry.visitorEmail,
      entry.visitorName,
      entry.department,
      entry.jobTitle || null,
      entry.managerEmail || null,
      JSON.stringify(entry.groups || []),
      entry.drive,
      entry.folder,
      entry.operation,
      entry.symptom,
      entry.description || "",
      entry.diagnosticResult,
      entry.diagExplanation || null,
      entry.ticketId,
      entry.chatTranscript || null,
      JSON.stringify(entry.clientInfo || {}),
      JSON.stringify(entry.tasks || []),
      JSON.stringify(entry.rawPayload || {}),
      entry.timestamp
    ]
  );
}

export async function insertToolCall(call: any): Promise<void> {
  if (!isDbReady()) return;
  await getPool().query(
    `
    INSERT INTO tool_calls (
      id, chat_id, method, path, tool_name, status_code, duration_ms,
      request_query, request_body, response_body, http_meta, db_trace, called_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      $8::jsonb, $9::jsonb, $10::jsonb, $11::jsonb, $12::jsonb, $13::timestamptz
    )
    ON CONFLICT (id) DO NOTHING
    `,
    [
      call.id,
      call.chatId || null,
      call.method,
      call.path,
      call.toolName,
      call.statusCode,
      call.durationMs,
      call.requestQuery ? JSON.stringify(call.requestQuery) : null,
      call.requestBody ? JSON.stringify(call.requestBody) : null,
      call.responseBody !== undefined ? JSON.stringify(call.responseBody) : null,
      JSON.stringify(call.httpMeta || {}),
      JSON.stringify(call.dbTrace || []),
      call.timestamp
    ]
  );
}

export async function listChatSessions(): Promise<any[]> {
  if (!isDbReady()) return [];
  const res = await getPool().query(
    `SELECT * FROM chat_sessions ORDER BY updated_at DESC LIMIT 100`
  );
  const callsRes = await getPool().query(
    `SELECT * FROM tool_calls WHERE chat_id IS NOT NULL ORDER BY called_at ASC`
  );
  const callsByChat = new Map<string, any[]>();
  for (const c of callsRes.rows) {
    const arr = callsByChat.get(c.chat_id) || [];
    arr.push(mapToolCallRow(c));
    callsByChat.set(c.chat_id, arr);
  }

  return res.rows.map((r) => ({
    id: r.id,
    timestamp: new Date(r.updated_at).toISOString(),
    source: r.source,
    event: r.latest_event,
    chatId: r.chat_id,
    visitorId: r.visitor_id,
    visitorEmail: r.visitor_email,
    visitorName: r.visitor_name,
    department: r.department,
    jobTitle: r.job_title || undefined,
    managerEmail: r.manager_email || undefined,
    groups: r.security_groups || [],
    drive: r.drive,
    folder: r.folder,
    operation: r.operation,
    symptom: r.symptom,
    description: r.description || "",
    diagnosticResult: r.diagnostic_result,
    diagExplanation: r.diag_explanation || undefined,
    ticketId: r.ticket_id,
    chatTranscript: r.chat_transcript || undefined,
    clientInfo: r.client_info || {},
    tasks: r.tasks || [],
    rawPayload: r.raw_payload || {},
    toolCalls: callsByChat.get(r.chat_id) || []
  }));
}

function mapToolCallRow(r: any) {
  return {
    id: r.id,
    timestamp: new Date(r.called_at).toISOString(),
    method: r.method,
    path: r.path,
    toolName: r.tool_name,
    ...(r.chat_id ? { chatId: r.chat_id } : {}),
    statusCode: r.status_code,
    durationMs: r.duration_ms,
    requestQuery: r.request_query || undefined,
    requestBody: r.request_body || undefined,
    responseBody: r.response_body,
    httpMeta: r.http_meta || undefined,
    dbTrace: r.db_trace || []
  };
}

export async function getDbStats() {
  if (!isDbReady()) {
    return { connected: false, storageMode: "test-isolated" };
  }
  const [countsRes, seqRes, dbInfoRes] = await Promise.all([
    getPool().query(`
      SELECT
        (SELECT count(*)::int FROM chat_sessions) AS chat_sessions,
        (SELECT count(*)::int FROM tool_calls) AS tool_calls,
        (SELECT count(*)::int FROM it_cases) AS it_cases,
        (SELECT count(*)::int FROM it_case_history) AS it_case_history
    `),
    getPool().query(`SELECT last_value::int AS seq_val, is_called FROM it_case_seq`),
    getPool().query(`SELECT current_database() AS db_name, inet_server_addr()::text AS server_ip, inet_server_port() AS server_port`)
  ]);
  const counts = countsRes.rows[0] || {};
  const seq = seqRes.rows[0] || {};
  const info = dbInfoRes.rows[0] || {};
  return {
    connected: true,
    storageMode: "postgresql",
    database: info.db_name,
    serverHost: info.server_ip || "unix-socket",
    serverPort: info.server_port,
    eventsDbHost: readEnvValue("SHARED_DRIVE_HOST"),
    eventsDbName: readEnvValue("SHARED_DRIVE_DB"),
    counts: {
      chat_sessions: counts.chat_sessions || 0,
      tool_calls: counts.tool_calls || 0,
      it_cases: counts.it_cases || 0,
      it_case_history: counts.it_case_history || 0
    },
    nextTicketNumber: seq.is_called ? Number(seq.seq_val) + 1 : Number(seq.seq_val)
  };
}

export async function listToolCalls(): Promise<any[]> {
  if (!isDbReady()) return [];
  const res = await getPool().query(
    `SELECT * FROM tool_calls ORDER BY called_at DESC LIMIT 300`
  );
  return res.rows.map(mapToolCallRow);
}

export async function createDbCase(data: {
  id?: string;
  chatId?: string;
  requesterEmail?: string;
  drive: string;
  folder: string;
  symptom: string;
  operation: string;
  description: string;
  diagnosticResult?: string;
  createdAt?: string;
}): Promise<CaseRecord> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    let caseId = data.id;
    if (!caseId) {
      const seqRes = await client.query(`SELECT nextval('it_case_seq') AS num`);
      caseId = `DRV-${seqRes.rows[0].num}`;
    }
    const now = data.createdAt || new Date().toISOString();
    const requesterEmail = data.requesterEmail || "unknown@example.test";
    const diagnosticResult = data.diagnosticResult || "CONFIRMED_DENIAL";

    await client.query(
      `
      INSERT INTO it_cases (
        id, chat_id, requester_email, drive, folder, symptom, operation,
        description, diagnostic_result, approval_status, status, assigned_team,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        $8, $9, 'AUTO_APPROVED', 'OPEN', 'IT Service Desk (Tier 1)',
        $10::timestamptz, $10::timestamptz
      )
      ON CONFLICT (id) DO NOTHING
      `,
      [
        caseId,
        data.chatId || null,
        requesterEmail,
        data.drive,
        data.folder,
        data.symptom,
        data.operation,
        data.description,
        diagnosticResult,
        now
      ]
    );

    const histCheck = await client.query(`SELECT id FROM it_case_history WHERE case_id = $1 LIMIT 1`, [caseId]);
    if (histCheck.rows.length === 0) {
      await client.query(
        `INSERT INTO it_case_history (case_id, actor, action, note, created_at) VALUES ($1, $2, $3, $4, $5::timestamptz)`,
        [
          caseId,
          "System / Auto-Approval Engine",
          "Case Created",
          "Submitted via Comm100 chat form. Policy Auto-Approval applied.",
          now
        ]
      );
    }

    await client.query("COMMIT");
    const created = await getDbCase(caseId);
    if (!created) throw new Error("Failed to read created case");
    return created;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

async function hydrateCases(rows: any[]): Promise<CaseRecord[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const histRes = await getPool().query(
    `SELECT * FROM it_case_history WHERE case_id = ANY($1::text[]) ORDER BY created_at ASC, id ASC`,
    [ids]
  );
  const histByCase = new Map<string, CaseRecord["history"]>();
  for (const h of histRes.rows) {
    const list = histByCase.get(h.case_id) || [];
    list.push({
      timestamp: new Date(h.created_at).toISOString(),
      actor: h.actor,
      action: h.action,
      note: h.note
    });
    histByCase.set(h.case_id, list);
  }
  return rows.map((r) => ({
    id: r.id,
    requesterEmail: r.requester_email,
    drive: r.drive,
    folder: r.folder,
    symptom: r.symptom,
    operation: r.operation,
    description: r.description,
    diagnosticResult: r.diagnostic_result,
    approvalStatus: r.approval_status,
    status: r.status,
    assignedTeam: r.assigned_team,
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    history: histByCase.get(r.id) || []
  }));
}

export async function getDbCase(caseId: string): Promise<CaseRecord | undefined> {
  if (!isDbReady()) return undefined;
  const res = await getPool().query(`SELECT * FROM it_cases WHERE id = $1`, [caseId.toUpperCase()]);
  if (res.rows.length === 0) return undefined;
  const hydrated = await hydrateCases(res.rows);
  return hydrated[0];
}

export async function getDbCaseByChatId(chatId: string): Promise<CaseRecord | undefined> {
  if (!isDbReady()) return undefined;
  const res = await getPool().query(
    `SELECT * FROM it_cases WHERE chat_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [chatId]
  );
  if (res.rows.length === 0) return undefined;
  const hydrated = await hydrateCases(res.rows);
  return hydrated[0];
}

export async function listDbCases(): Promise<CaseRecord[]> {
  if (!isDbReady()) return [];
  const res = await getPool().query(`SELECT * FROM it_cases ORDER BY created_at DESC`);
  return hydrateCases(res.rows);
}

export async function updateDbCaseStatus(
  caseId: string,
  newStatus: CaseRecord["status"],
  note: string,
  actor: string
): Promise<CaseRecord | null> {
  if (!isDbReady()) return null;
  const normalizedId = caseId.toUpperCase();
  const currentRes = await getPool().query(`SELECT status FROM it_cases WHERE id = $1`, [normalizedId]);
  if (currentRes.rows.length === 0) return null;

  const currentStatus = currentRes.rows[0].status as CaseRecord["status"];
  if (!isValidCaseTransition(currentStatus, newStatus)) {
    throw new Error(`Cannot transition case ${normalizedId} from ${currentStatus} to ${newStatus}`);
  }

  const now = new Date().toISOString();
  await getPool().query(
    `UPDATE it_cases SET status = $1, updated_at = $2::timestamptz WHERE id = $3`,
    [newStatus, now, normalizedId]
  );

  await getPool().query(
    `INSERT INTO it_case_history (case_id, actor, action, note, created_at) VALUES ($1, $2, $3, $4, $5::timestamptz)`,
    [normalizedId, actor, `Status changed to ${newStatus}`, note, now]
  );

  return (await getDbCase(normalizedId)) || null;
}

function escapeLikePrefix(prefix: string): string {
  return prefix.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/** Delete synthetic harness test records strictly matching a `harness-*` chat_id prefix. */
export async function deleteDbSessionsByPrefix(prefix: string): Promise<{
  deletedCases: number;
  deletedToolCalls: number;
  deletedSessions: number;
}> {
  if (!/^harness-[a-zA-Z0-9_-]{1,64}$/.test(prefix)) {
    throw new Error("Cleanup prefix must match /^harness-[a-zA-Z0-9_-]{1,64}$/");
  }
  if (!isDbReady()) {
    return { deletedCases: 0, deletedToolCalls: 0, deletedSessions: 0 };
  }
  const pattern = `${escapeLikePrefix(prefix)}%`;
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const casesRes = await client.query(
      `DELETE FROM it_cases WHERE chat_id LIKE $1 ESCAPE '\\'`,
      [pattern]
    );
    const callsRes = await client.query(
      `DELETE FROM tool_calls WHERE chat_id LIKE $1 ESCAPE '\\'`,
      [pattern]
    );
    const sessRes = await client.query(
      `DELETE FROM chat_sessions WHERE chat_id LIKE $1 ESCAPE '\\'`,
      [pattern]
    );
    await client.query("COMMIT");
    return {
      deletedCases: casesRes.rowCount || 0,
      deletedToolCalls: callsRes.rowCount || 0,
      deletedSessions: sessRes.rowCount || 0
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

/** Truncate all operational tables and reset it_case_seq to 1001. */
export async function truncateAllDbTables(): Promise<void> {
  if (!isDbReady()) return;
  await getPool().query("TRUNCATE TABLE it_case_history, it_cases, tool_calls, chat_sessions RESTART IDENTITY CASCADE");
  await getPool().query("ALTER SEQUENCE it_case_seq RESTART WITH 1001");
}

