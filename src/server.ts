import fs from "node:fs";
import path from "node:path";
import express from "express";
import cors from "cors";
import promClient from "prom-client";
import { getSamlUserByEmail, resolveSubmittedSessionIdentity } from "./data/samlUsers.js";
import { buildDynamicResolutionGuidance, evaluateAccess, getDepartmentCatalog, isResolvedInChatChoice } from "./data/drivesAndAcls.js";
import { clearAllCasesInMemory, createCase, deleteCase, getCase, isValidCaseStatus, listCases, updateCaseStatus } from "./data/caseStore.js";
import { renderOutlookDashboard } from "./dashboardHtml.js";
import {
  initDb,
  isDbReady,
  requireDbReady,
  upsertChatSession,
  insertToolCall,
  listChatSessions,
  listToolCalls,
  createDbCase,
  getDbCase,
  getDbCaseByChatId,
  listDbCases,
  updateDbCaseStatus,
  deleteDbSessionsByPrefix,
  truncateAllDbTables,
  getDbStats
} from "./db/postgres.js";
import { requireEnvInt, requireEnvValue } from "./db/env.js";
import { deleteEventRowsByChatPrefix, initEventsDb, isEventsDbReady, logEvent, truncateEventsTable } from "./db/eventsDb.js";
import {
  getPlaywrightUiState,
  importPlaywrightRun,
  resolveSafeRunFile,
  savePlaywrightUiConfig,
  startPlaywrightRun,
  stopPlaywrightRun
} from "../harness/uiController.js";

const isTestEnv = process.env.NODE_ENV === "test";
const app = express();
const PORT = isTestEnv ? 0 : requireEnvInt("PORT");
const BACKEND_TARGET_URL = isTestEnv ? "http://127.0.0.1" : requireEnvValue("BACKEND_TARGET_URL");
const BACKEND_HOST_LABEL = new URL(BACKEND_TARGET_URL).host;
const COMM100_PREVIEW_URL = isTestEnv ? "" : requireEnvValue("COMM100_PREVIEW_URL");
const COMM100_PREVIEW_HOST = COMM100_PREVIEW_URL ? new URL(COMM100_PREVIEW_URL).host : "comm100-test";
const EVENTS_DB_LABEL = isTestEnv
  ? "test-isolated/events"
  : `${requireEnvValue("SHARED_DRIVE_HOST")}/${requireEnvValue("SHARED_DRIVE_DB")}`;

const metricsRegistry = new promClient.Registry();
promClient.collectDefaultMetrics({ register: metricsRegistry });

const httpRequestsTotal = new promClient.Counter({
  name: "http_requests_total",
  help: "Total number of HTTP requests",
  labelNames: ["method", "route", "status_code"] as const,
  registers: [metricsRegistry]
});

const httpRequestDurationSeconds = new promClient.Histogram({
  name: "http_request_duration_seconds",
  help: "HTTP request duration in seconds",
  labelNames: ["method", "route", "status_code"] as const,
  buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
  registers: [metricsRegistry]
});

const casesDeflectedTotal = new promClient.Counter({
  name: "cases_deflected_total",
  help: "Total number of issues resolved in Comm100 chat without raising an IT ticket",
  registers: [metricsRegistry]
});

const casesCreatedTotal = new promClient.Counter({
  name: "cases_created_total",
  help: "Total number of IT Service Desk tickets raised",
  registers: [metricsRegistry]
});

function setNoCacheHeaders(res: express.Response) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
}

app.use(cors());
app.use(express.json());

// Prometheus HTTP instrumentation (low-cardinality labels only: method, route, status_code)
app.use((req, res, next) => {
  const startNs = process.hrtime.bigint();
  res.on("finish", () => {
    const durationSec = Number(process.hrtime.bigint() - startNs) / 1e9;
    const matchedRoute = req.route?.path
      ? (Array.isArray(req.route.path) ? req.path : String(req.route.path))
      : (req.path === "/metrics" ? "/metrics" : "unmatched");
    const labels = {
      method: req.method,
      route: matchedRoute,
      status_code: String(res.statusCode)
    };
    httpRequestsTotal.inc(labels);
    httpRequestDurationSeconds.observe(labels, durationSec);
  });
  next();
});

export interface Comm100EventLog {
  id: string;
  timestamp: string;
  source: string;
  event: string;
  chatId: string;
  visitorId: string;
  visitorEmail: string;
  visitorName: string;
  department: string;
  jobTitle?: string;
  managerEmail?: string;
  groups?: string[];
  drive: string;
  folder: string;
  operation: string;
  symptom: string;
  description: string;
  diagnosticResult: string;
  diagExplanation?: string;
  ticketId: string;
  chatTranscript?: string;
  clientInfo: {
    city?: string;
    state?: string;
    country?: string;
    ip?: string;
    durationSeconds?: number;
    timeZone?: string;
    browser?: string;
    operatingSystem?: string;
    screenResolution?: string;
    language?: string;
    visits?: number;
    chats?: number;
    landingPage?: string;
    referrerUrl?: string;
  };
  tasks: {
    id: string;
    title: string;
    assignedTo: string;
    actionRequired: string;
    status: string;
  }[];
  rawPayload: any;
  toolCalls?: ToolCallRecord[];
}

export interface DbTraceEntry {
  targetDb: string;
  table: string;
  operation: string;
  detail: string;
}

export interface HttpIngressMeta {
  protocol: string;
  host: string;
  fullUrl: string;
  ingressType: string;
  clientIp: string;
  cfRay?: string;
  cfCountry?: string;
  userAgent?: string;
  origin?: string;
  contentType?: string;
  headers: Record<string, string>;
}

export interface ToolCallRecord {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  toolName: string;
  chatId?: string;
  statusCode: number;
  durationMs: number;
  requestQuery: any;
  requestBody: any;
  responseBody: any;
  httpMeta?: HttpIngressMeta;
  dbTrace?: DbTraceEntry[];
}

export const COMM100_LOGS: Comm100EventLog[] = [];
export const TOOL_CALL_LOGS: ToolCallRecord[] = [];

function pushDbTrace(res: express.Response, entry: DbTraceEntry) {
  if (!Array.isArray(res.locals.dbTrace)) {
    res.locals.dbTrace = [];
  }
  res.locals.dbTrace.push(entry);
}

function buildHttpMeta(req: express.Request): HttpIngressMeta {
  const fwdProto = String(req.get("x-forwarded-proto") || "").split(",")[0].trim().toLowerCase();
  const cfVisitor = String(req.get("cf-visitor") || "");
  const protocol = fwdProto || (cfVisitor.includes("https") ? "https" : req.protocol || "http");
  const host = String(req.get("x-forwarded-host") || req.get("host") || BACKEND_HOST_LABEL);
  const cfRay = req.get("cf-ray") || undefined;
  const isTunnel = Boolean(cfRay || host.includes("trycloudflare.com") || protocol === "https");
  const ingressType = isTunnel
    ? `HTTPS via Cloudflare Tunnel -> Express :${PORT}`
    : `Direct HTTP -> Express :${PORT}`;
  const clientIp = String(
    req.get("cf-connecting-ip") ||
      String(req.get("x-forwarded-for") || "").split(",")[0].trim() ||
      req.ip ||
      req.socket?.remoteAddress ||
      ""
  );
  const safeHeaderNames = [
    "host",
    "x-forwarded-proto",
    "x-forwarded-host",
    "x-forwarded-for",
    "cf-connecting-ip",
    "cf-ray",
    "cf-ipcountry",
    "user-agent",
    "origin",
    "referer",
    "content-type",
    "x-caller"
  ];
  const headers: Record<string, string> = {};
  for (const h of safeHeaderNames) {
    const val = req.get(h);
    if (val) headers[h] = val;
  }
  return {
    protocol,
    host,
    fullUrl: `${protocol}://${host}${req.originalUrl || req.url}`,
    ingressType,
    clientIp,
    ...(cfRay ? { cfRay } : {}),
    ...(req.get("cf-ipcountry") ? { cfCountry: req.get("cf-ipcountry") } : {}),
    ...(req.get("user-agent") ? { userAgent: req.get("user-agent") } : {}),
    ...(req.get("origin") || req.get("referer") ? { origin: req.get("origin") || req.get("referer") } : {}),
    ...(req.get("content-type") ? { contentType: req.get("content-type") } : {}),
    headers
  };
}

function parseTranscriptField(transcript: string, label: string): string {
  if (!transcript) return "";
  const match = transcript.match(new RegExp(`^${label}:\\s*(.+)$`, "mi"));
  return match ? match[1].split("⊙")[0].trim() : "";
}

function recordComm100Event(source: string, eventName: string, body: any, extra?: any): Comm100EventLog {
  const resolvedChatId = body?.chatId || body?.ChatId || body?.chat?.id || body?.visitor?.chat_id || extra?.chatId || "";
  const existingIdx = resolvedChatId
    ? COMM100_LOGS.findIndex((l) => l.chatId === resolvedChatId)
    : -1;
  const existing = existingIdx !== -1 ? COMM100_LOGS[existingIdx] : undefined;

  const transcript = String(body?.chat?.chat_transcript || body?.chat_transcript || existing?.chatTranscript || "");
  const identity = resolveSubmittedSessionIdentity({
    explicitEmail: extra?.email,
    formEmail: extractFieldValue(body, "email", "Email", ""),
    transcriptEmail: parseTranscriptField(transcript, "Requester"),
    existingEmail: existing?.visitorEmail,
    transcript
  });
  const email = identity.submittedEmail;
  const isFormAbandoned = identity.isFormAbandoned;

  const drive =
    extra?.drive ||
    extractFieldValue(body, "drive", "Shared Drive", "") ||
    parseTranscriptField(transcript, "Shared Drive") ||
    existing?.drive ||
    "";

  const folder =
    extra?.folder ||
    extractFieldValue(body, "folder", "Folder Path", "") ||
    parseTranscriptField(transcript, "Folder") ||
    existing?.folder ||
    "";

  const operation =
    extra?.operation ||
    extractFieldValue(body, "operation", "Affected Operation", "") ||
    parseTranscriptField(transcript, "Operation") ||
    existing?.operation ||
    "";

  const symptom =
    extra?.symptom ||
    extractFieldValue(body, "symptom", "Access Symptom", "") ||
    parseTranscriptField(transcript, "Symptom") ||
    existing?.symptom ||
    "";

  const description =
    extra?.description ||
    extractFieldValue(body, "description", "Issue Description", "") ||
    parseTranscriptField(transcript, "Description") ||
    existing?.description ||
    "";

  const transcriptVerdict = transcript.includes("CONFIRMED_DENIAL")
    ? "CONFIRMED_DENIAL"
    : transcript.includes("CONFIRMED_ACCESS")
    ? "CONFIRMED_ACCESS"
    : transcript.includes("INCONCLUSIVE")
    ? "INCONCLUSIVE"
    : "";

  const diagResult =
    extra?.diagResult ||
    extractFieldValue(body, "diagnostic_result", "Diagnostic Result", "") ||
    extractFieldValue(body, "diag_result", "Diagnostic Result", "") ||
    existing?.diagnosticResult ||
    transcriptVerdict ||
    "N/A";

  const diagExplanation =
    extra?.diagExplanation ||
    extractFieldValue(body, "diag_explanation", "Diagnostic Explanation", "") ||
    existing?.diagExplanation ||
    "";

  const ticketId =
    extra?.ticketId ||
    extractFieldValue(body, "ticket_id", "Ticket ID", "") ||
    existing?.ticketId ||
    "N/A";

  const samlUser = identity.samlUser;
  const visitorName = identity.visitorName;
  const department = identity.department;

  const entry: Comm100EventLog = {
    id: existing ? existing.id : "log_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    timestamp: new Date().toISOString(),
    source,
    event: eventName || body?.event || body?.eventType || "liveChatEvent",
    chatId: resolvedChatId || "live-session-" + Date.now().toString().slice(-4),
    visitorId: body?.visitorId || body?.VisitorId || body?.visitor?.id || existing?.visitorId || "N/A",
    visitorEmail: identity.visitorEmail,
    visitorName,
    department,
    jobTitle: samlUser?.jobTitle,
    managerEmail: samlUser?.managerEmail,
    groups: samlUser?.groups,
    drive: drive || "N/A",
    folder: folder || "N/A",
    operation: operation || "N/A",
    symptom: symptom || "N/A",
    description,
    diagnosticResult: diagResult,
    diagExplanation: diagExplanation || undefined,
    ticketId,
    chatTranscript: transcript || undefined,
    clientInfo: {
      city: body?.visitorInfo?.city || body?.Visitor?.city || body?.visitor?.city || existing?.clientInfo?.city || "N/A",
      state: body?.visitorInfo?.state || body?.Visitor?.state || body?.visitor?.state || existing?.clientInfo?.state || "",
      country: body?.visitorInfo?.country || body?.Visitor?.country || body?.visitor?.country || existing?.clientInfo?.country || "",
      ip: body?.visitorInfo?.ip || body?.Visitor?.ip || body?.visitor?.ip || existing?.clientInfo?.ip || "",
      durationSeconds: body?.visitorInfo?.timeOnWebSite ?? existing?.clientInfo?.durationSeconds,
      timeZone: body?.visitorInfo?.timeZone || body?.Visitor?.time_zone || body?.visitor?.time_zone || existing?.clientInfo?.timeZone,
      browser: body?.visitorInfo?.browser || body?.Visitor?.browser || body?.visitor?.browser || existing?.clientInfo?.browser,
      operatingSystem: body?.visitorInfo?.operatingSystem || body?.Visitor?.operating_system || body?.visitor?.operating_system || existing?.clientInfo?.operatingSystem,
      screenResolution: body?.visitorInfo?.screenResolution || body?.Visitor?.screen_resolution || body?.visitor?.screen_resolution || existing?.clientInfo?.screenResolution,
      language: body?.visitorInfo?.language || body?.Visitor?.language || body?.visitor?.language || existing?.clientInfo?.language,
      visits: body?.visitorInfo?.visits ?? body?.Visitor?.visits ?? body?.visitor?.visits ?? existing?.clientInfo?.visits,
      chats: body?.visitorInfo?.chats ?? body?.Visitor?.chats ?? body?.visitor?.chats ?? existing?.clientInfo?.chats,
      landingPage: body?.visitorInfo?.landingPage || body?.Visitor?.landing_page || body?.visitor?.landing_page || existing?.clientInfo?.landingPage,
      referrerUrl: body?.visitorInfo?.referrerUrl || body?.Visitor?.referrer_url || body?.visitor?.referrer_url || existing?.clientInfo?.referrerUrl
    },
    tasks: [
      {
        id: "task_" + (ticketId !== "N/A" ? ticketId : "diag"),
        title: ticketId !== "N/A" ? ("Remediate IT Case " + ticketId) : (diagResult !== "N/A" ? "Review Drive Access Permissions" : (isFormAbandoned ? "Form Cancelled / Not Submitted" : "Review Live Chat Session")),
        assignedTo: "IT Service Desk Tier 1",
        actionRequired: diagResult === "CONFIRMED_ACCESS"
          ? `User (${email || "visitor"}) holds valid ${department} group grant. Resolve local credential cache or network drive sync.`
          : (diagResult === "CONFIRMED_DENIAL"
              ? `Access denied by ${department} ACL policy. Seek manager approval (${samlUser?.managerEmail || "manager"}) for group membership.`
              : diagResult === "INCONCLUSIVE"
              ? "Platform caveat: verify drive path or Tier 2 ACL mapping."
              : (isFormAbandoned ? "Visitor ended or cancelled the chat without submitting the shared-drive form." : "Live chat transcript received. Review conversation details.")),
        status: ticketId !== "N/A" ? "OPEN" : (diagResult !== "N/A" ? "IN_PROGRESS" : (isFormAbandoned ? "CANCELLED" : "LOGGED"))
      }
    ],
    rawPayload: body,
    toolCalls: existing?.toolCalls || []
  };

  if (existingIdx !== -1) {
    COMM100_LOGS.splice(existingIdx, 1);
  }
  COMM100_LOGS.unshift(entry);
  if (COMM100_LOGS.length > 100) COMM100_LOGS.pop();
  upsertChatSession(entry).catch((err) => console.error("[Postgres] upsertChatSession error:", err?.message || err));
  return entry;
}

function resolveToolName(method: string, path: string): string {
  if (path.startsWith("/api/catalog")) return "get_available_folders (/api/catalog)";
  if (path.startsWith("/api/diagnose")) return "evaluate_access (/api/diagnose)";
  if (path.startsWith("/api/resolve")) return "resolve_or_escalate (/api/resolve)";
  if (path === "/api/cases" && method === "POST") return "create_it_case (/api/cases)";
  if (path.startsWith("/api/cases/") && method === "PATCH") return "update_case_status (PATCH /api/cases)";
  if (path.startsWith("/api/comm100-webhook")) return "live_chat_webhook (/api/comm100-webhook)";
  if (path.startsWith("/form/request")) return "render_custom_form (/form/request)";
  if (path.startsWith("/api/form-submit-log")) return "form_submit_telemetry (/api/form-submit-log)";
  return `${method} ${path}`;
}

// Incoming Request & Full Tool-Call Telemetry Middleware
app.use((req, res, next) => {
  const startMs = Date.now();
  console.log(`\n[${new Date().toISOString()}] === INCOMING ${req.method} ${req.url} ===`);
  if (req.body && Object.keys(req.body).length > 0) {
    console.log("Payload:", JSON.stringify(req.body, null, 2));
  }

  const reqPath = req.path || req.url.split("?")[0];
  const isDashboardUiCaller = req.get("x-caller") === "dashboard-ui";
  const skipTelemetry =
    isDashboardUiCaller ||
    reqPath === "/metrics" ||
    reqPath === "/api/db-stats" ||
    reqPath === "/api/webhook-logs" ||
    reqPath === "/api/tool-calls" ||
    reqPath === "/api/client-log" ||
    reqPath === "/api/test-cleanup" ||
    reqPath.startsWith("/api/playwright") ||
    reqPath === "/favicon.ico" ||
    reqPath === "/" ||
    reqPath === "/dashboard" ||
    reqPath === "/admin" ||
    reqPath === "/admin/dashboard" ||
    reqPath === "/tasks" ||
    (reqPath === "/api/cases" && req.method === "GET");

  if (skipTelemetry) {
    return next();
  }

  let capturedResponse: any = undefined;
  const origJson = res.json.bind(res);
  const origSend = res.send.bind(res);

  res.json = ((body: any) => {
    capturedResponse = body;
    return origJson(body);
  }) as any;

  res.send = ((body: any) => {
    if (capturedResponse === undefined) {
      if (typeof body === "string" && body.trim().startsWith("<!DOCTYPE html")) {
        capturedResponse = "[HTML Document]";
      } else {
        capturedResponse = body;
      }
    }
    return origSend(body);
  }) as any;

  const httpMeta = buildHttpMeta(req);

  res.on("finish", () => {
    const durationMs = Date.now() - startMs;
    const body = req.body || {};
    const chatId = body?.chatId || body?.ChatId || body?.chat?.id || body?.visitor?.chat_id || req.query?.chatId || undefined;
    const handlerTrace: DbTraceEntry[] = Array.isArray(res.locals.dbTrace) ? [...res.locals.dbTrace] : [];
    if (isDbReady()) {
      handlerTrace.push({
        targetDb: "PostgreSQL (DATABASE_URL)",
        table: "tool_calls",
        operation: "INSERT",
        detail: `Logged ${req.method} ${reqPath} (${res.statusCode}, ${durationMs}ms)`
      });
    }
    if (isEventsDbReady() && reqPath !== "/metrics") {
      handlerTrace.push({
        targetDb: `EventsDB (${EVENTS_DB_LABEL})`,
        table: "events",
        operation: "INSERT",
        detail: `http_request telemetry (${res.statusCode})`
      });
    }

    const record: ToolCallRecord = {
      id: "call_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
      timestamp: new Date().toISOString(),
      method: req.method,
      path: reqPath,
      toolName: resolveToolName(req.method, reqPath),
      ...(chatId ? { chatId: String(chatId) } : {}),
      statusCode: res.statusCode,
      durationMs,
      requestQuery: req.query && Object.keys(req.query).length > 0 ? req.query : undefined,
      requestBody: body && Object.keys(body).length > 0 ? body : undefined,
      responseBody: capturedResponse,
      httpMeta,
      dbTrace: handlerTrace
    };

    TOOL_CALL_LOGS.unshift(record);
    if (TOOL_CALL_LOGS.length > 300) TOOL_CALL_LOGS.pop();
    insertToolCall(record).catch((err) => console.error("[Postgres] insertToolCall error:", err?.message || err));
    if (reqPath !== "/metrics") {
      const reqUserId = extractFieldValue(body, "email", "Email", "") || String(req.query?.email || req.query?.visitorEmail || "");
      logEvent({
        eventType: "http_request",
        verdict: String(res.statusCode),
        userId: reqUserId,
        chatId: chatId ? String(chatId) : "",
        requestId: String(req.get("x-request-id") || record.id),
        latencyMs: durationMs,
        metadata: {
          method: req.method,
          path: reqPath,
          toolName: record.toolName,
          statusCode: res.statusCode
        }
      });
    }

    if (chatId) {
      const session = COMM100_LOGS.find((l) => l.chatId === String(chatId));
      if (session) {
        if (!session.toolCalls) session.toolCalls = [];
        session.toolCalls.push(record);
      }
    }
  });

  next();
});

// Prometheus metrics
app.get("/metrics", async (_req, res) => {
  res.setHeader("Content-Type", metricsRegistry.contentType);
  res.send(await metricsRegistry.metrics());
});

// Health check
app.get("/api/health", (_req, res) => {
  res.json({
    status: "healthy",
    service: "Comm100 Shared-Drive POC Backend",
    timestamp: new Date().toISOString()
  });
});

// Helper to reliably extract values from Comm100's diverse payload structures
function extractFieldValue(body: any, fieldKey: string, formLabel: string, defaultValue: string = ""): string {
  // 1. Check Comm100 variables dictionary ({!Variable.Drive}, {!Variable.folder}, etc.)
  if (body?.variables && typeof body.variables === "object") {
    for (const [k, v] of Object.entries(body.variables)) {
      const cleanKey = k
        .replace(/^\{\s*!?Variable\./i, "")
        .replace(/\}$/, "")
        .trim()
        .toLowerCase();
      if (cleanKey === fieldKey.toLowerCase() && typeof v === "string" && v.trim() && !v.startsWith("{")) {
        return v.trim();
      }
    }
  }

  // 2. Check Comm100 FormValues array
  if (Array.isArray(body?.FormValues)) {
    const found = body.FormValues.find((f: any) => 
      f?.label?.toLowerCase().includes(formLabel.toLowerCase()) || 
      formLabel.toLowerCase().includes(String(f?.label || "").toLowerCase())
    );
    if (found && typeof found.value === "string" && found.value.trim() && !found.value.startsWith("{")) {
      return found.value.trim();
    }
  }

  // 3. Check direct JSON properties or additionalPostBody
  const direct = body?.[fieldKey] ?? body?.additionalPostBody?.[fieldKey];
  if (typeof direct === "string" && direct.trim() && !direct.startsWith("{")) {
    return direct.trim();
  }

  return defaultValue;
}

/**
 * Comm100 Webhook 1: Diagnose Access Request
 * Called right after the employee submits the in-chat form
 */
app.post("/api/diagnose", (req, res) => {
  const startMs = Date.now();
  const body = req.body || {};
  const drive = extractFieldValue(body, "drive", "Shared Drive", "Finance Share");
  const folder = extractFieldValue(body, "folder", "Folder Path", "/Reports");
  const symptom = extractFieldValue(body, "symptom", "Access Symptom", "Access Denied");
  const operation = extractFieldValue(body, "operation", "Affected Operation", "write");
  const description = extractFieldValue(body, "description", "Issue Description", "Permission denied");
  const email = extractFieldValue(body, "email", "Email", "");

  const samlUser = getSamlUserByEmail(email);
  const diag = evaluateAccess(samlUser.email, samlUser.groups, drive, folder, operation);
  const guidance = buildDynamicResolutionGuidance(drive, folder, diag, samlUser.managerEmail, operation, description);

  console.log(`[Diagnostic Evaluated] User: ${samlUser.email} | Drive: ${drive} | Folder: ${folder} | Result: ${diag.result} | SelfResolve: ${guidance.can_self_resolve}`);
  console.log(`Explanation: ${diag.explanation}`);

  // Log event into real-time dashboard store + PostgreSQL
  recordComm100Event("BOT_DIAGNOSE", "diagnoseEvaluated", body, {
    email,
    drive,
    folder,
    operation,
    symptom,
    description,
    diagResult: diag.result,
    diagExplanation: diag.explanation
  });
  if (isDbReady()) {
    pushDbTrace(res, {
      targetDb: "PostgreSQL (DATABASE_URL)",
      table: "chat_sessions",
      operation: "UPSERT",
      detail: `Saved diagnostic (${diag.result}) for ${samlUser.email}`
    });
  }
  logEvent({
    eventType: "access_eval",
    verdict: diag.result,
    userId: samlUser.email,
    chatId: String(body?.chatId || body?.ChatId || ""),
    requestId: String(req.get("x-request-id") || ""),
    latencyMs: Date.now() - startMs,
    metadata: {
      drive,
      folder,
      operation,
      symptom,
      canSelfResolve: guidance.can_self_resolve,
      recommendedAction: guidance.recommended_action
    }
  });
  if (isEventsDbReady()) {
    pushDbTrace(res, {
      targetDb: `EventsDB (${EVENTS_DB_LABEL})`,
      table: "events",
      operation: "INSERT",
      detail: `access_eval (${diag.result})`
    });
  }

  // Returns exact keys mapped in Comm100 plus dynamic self-service guidance
  res.json({
    result: diag.result,
    explanation: diag.explanation,
    status: "SUCCESS",
    can_self_resolve: guidance.can_self_resolve,
    recommended_action: guidance.recommended_action,
    remediation_steps: guidance.remediation_steps,
    chat_message: guidance.chat_message,
    primary_option: guidance.primary_option,
    secondary_option: guidance.secondary_option
  });
});

function isResolvedInChatRequest(body: any): boolean {
  const explicitFlag = body?.resolved === true || body?.resolved_in_chat === true;
  const rawChoice =
    body?.resolved_in_chat ??
    body?.resolved ??
    (body?.action ||
      body?.choice ||
      body?.selectedOption ||
      extractFieldValue(body, "resolution_choice", "Resolution Choice", "") ||
      body?.question ||
      body?.originalQuestion ||
      "");
  return isResolvedInChatChoice(rawChoice, explicitFlag);
}

async function handleResolveOrCreateCase(req: express.Request, res: express.Response) {
  const startMs = Date.now();
  const body = req.body || {};
  const drive = extractFieldValue(body, "drive", "Shared Drive", "Finance Share");
  const folder = extractFieldValue(body, "folder", "Folder Path", "/Reports");
  const symptom = extractFieldValue(body, "symptom", "Access Symptom", "Access Denied");
  const operation = extractFieldValue(body, "operation", "Affected Operation", "write");
  const description = extractFieldValue(body, "description", "Issue Description", "Permission denied");
  const email = extractFieldValue(body, "email", "Email", "");
  const chatId = body?.chatId || body?.ChatId || undefined;
  const samlUser = getSamlUserByEmail(email);
  const evaluatedDiag = evaluateAccess(samlUser.email, samlUser.groups, drive, folder, operation);
  const diagnosticResult =
    extractFieldValue(body, "diag_result", "Diagnostic Result", "") ||
    extractFieldValue(body, "diagnostic_result", "Diagnostic Result", "") ||
    evaluatedDiag.result;

  if (isResolvedInChatRequest(body)) {
    casesDeflectedTotal.inc();
    const logged = recordComm100Event("BOT_DEFLECTED", "issueDeflected", body, {
      email,
      drive,
      folder,
      operation,
      symptom,
      description,
      diagResult: diagnosticResult,
      diagExplanation: evaluatedDiag.explanation,
      ticketId: "DEFLECTED"
    });
    if (logged.tasks[0]) {
      logged.tasks[0].title = "Resolved in Comm100 (Ticket Deflected)";
      logged.tasks[0].status = "DEFLECTED";
      logged.tasks[0].actionRequired = "User confirmed self-service steps resolved the issue. No IT ticket raised.";
      upsertChatSession(logged).catch((err) => console.error("[Postgres] upsertChatSession error:", err?.message || err));
    }
    if (isDbReady()) {
      pushDbTrace(res, {
        targetDb: "PostgreSQL (DATABASE_URL)",
        table: "chat_sessions",
        operation: "UPSERT",
        detail: "Marked session DEFLECTED (no row inserted into it_cases)"
      });
    }
    logEvent({
      eventType: "case_deflected",
      verdict: "DEFLECTED",
      userId: email,
      chatId: chatId ? String(chatId) : "",
      requestId: String(req.get("x-request-id") || ""),
      latencyMs: Date.now() - startMs,
      metadata: { drive, folder, operation, symptom, diagnosticResult }
    });
    if (isEventsDbReady()) {
      pushDbTrace(res, {
        targetDb: `EventsDB (${EVENTS_DB_LABEL})`,
        table: "events",
        operation: "INSERT",
        detail: "case_deflected (DEFLECTED)"
      });
    }

    console.log(`[Ticket Deflected] User: ${email} | Drive: ${drive} | Folder: ${folder}`);
    const deflectedMsg = "Glad that resolved your issue! No IT ticket was created.";
    return res.json({
      status: "DEFLECTED",
      ticket_created: false,
      ticket_id: "N/A",
      chat_message: deflectedMsg,
      ticket_message: deflectedMsg
    });
  }

  // Idempotency check: prevent duplicate tickets for the same chatId
  if (!isTestEnv) requireDbReady();
  if (chatId) {
    let existingCase = isDbReady() ? await getDbCaseByChatId(String(chatId)) : undefined;
    if (!existingCase && isTestEnv) {
      const existingLog = COMM100_LOGS.find((l) => l.chatId === String(chatId) && l.ticketId && l.ticketId !== "N/A" && l.ticketId !== "DEFLECTED");
      if (existingLog) existingCase = getCase(existingLog.ticketId);
    }
    if (existingCase) {
      const existingMsg = `Ticket ${existingCase.id} is already open (${existingCase.status}) and assigned to ${existingCase.assignedTeam}.`;
      return res.json({
        caseId: existingCase.id,
        ticket_id: existingCase.id,
        ticket_created: false,
        status: existingCase.status,
        assignedTeam: existingCase.assignedTeam,
        chat_message: existingMsg,
        ticket_message: existingMsg
      });
    }
  }

  const newCase = isDbReady()
    ? await createDbCase({
        chatId,
        requesterEmail: email,
        drive,
        folder,
        symptom,
        operation,
        description,
        diagnosticResult
      })
    : createCase({
        requesterEmail: email,
        drive,
        folder,
        symptom,
        operation,
        description,
        diagnosticResult
      });

  casesCreatedTotal.inc();
  console.log(`[Ticket Created] ID: ${newCase.id} | Status: ${newCase.status}`);

  // Log event into real-time dashboard store + PostgreSQL
  recordComm100Event("BOT_TICKET", "ticketCreated", body, {
    email,
    drive,
    folder,
    operation,
    symptom,
    description,
    diagResult: diagnosticResult,
    diagExplanation: evaluatedDiag.explanation,
    ticketId: newCase.id
  });
  if (isDbReady()) {
    pushDbTrace(res, {
      targetDb: "PostgreSQL (DATABASE_URL)",
      table: "it_cases",
      operation: "INSERT",
      detail: `Created ${newCase.id} (status=OPEN) via it_case_seq`
    });
    pushDbTrace(res, {
      targetDb: "PostgreSQL (DATABASE_URL)",
      table: "it_case_history",
      operation: "INSERT",
      detail: `Case Created audit row (FK -> ${newCase.id})`
    });
    pushDbTrace(res, {
      targetDb: "PostgreSQL (DATABASE_URL)",
      table: "chat_sessions",
      operation: "UPSERT",
      detail: `Linked ticket_id=${newCase.id}`
    });
  }
  logEvent({
    eventType: "case_created",
    verdict: diagnosticResult,
    userId: email,
    chatId: chatId ? String(chatId) : "",
    requestId: String(req.get("x-request-id") || ""),
    latencyMs: Date.now() - startMs,
    metadata: { ticketId: newCase.id, drive, folder, operation, symptom, status: newCase.status }
  });
  if (isEventsDbReady()) {
    pushDbTrace(res, {
      targetDb: `EventsDB (${EVENTS_DB_LABEL})`,
      table: "events",
      operation: "INSERT",
      detail: `case_created (${newCase.id})`
    });
  }

  // Returns exact key that Comm100 mapped to {ticket_id} plus dynamic chat_message
  const createdMsg = `Ticket ${newCase.id} has been raised and assigned to ${newCase.assignedTeam}. Our team is reviewing your access.`;
  return res.json({
    caseId: newCase.id,
    ticket_id: newCase.id,
    ticket_created: true,
    status: newCase.status,
    assignedTeam: newCase.assignedTeam,
    chat_message: createdMsg,
    ticket_message: createdMsg
  });
}

/**
 * Comm100 Webhook 2: Resolve in Chat OR Create IT Case
 */
app.post("/api/resolve", handleResolveOrCreateCase);
app.post("/api/cases", handleResolveOrCreateCase);

/**
 * Comm100 Live Chat Webhook Receiver: /api/comm100-webhook
 * Target URL configured in Comm100 for Live Chat Webhook events
 * (Chat is requested, Chat is wrapped up, Chat is transferred, Agent status changes)
 */
app.all("/api/comm100-webhook", (req, res) => {
  const startMs = Date.now();
  const body = req.body || {};
  const event = body.event || body.eventType || req.headers["x-comm100-event"] || "liveChatWebhook";
  console.log(`[Comm100 Live Chat Webhook Received] Event: ${event}`);

  const logged = recordComm100Event("LIVE_CHAT_WEBHOOK", String(event), body);
  if (isDbReady()) {
    pushDbTrace(res, {
      targetDb: "PostgreSQL (DATABASE_URL)",
      table: "chat_sessions",
      operation: "UPSERT",
      detail: `Saved ${String(event)} transcript & full raw_payload (PK chat_id=${logged.chatId})`
    });
  }
  logEvent({
    eventType: "comm100_webhook",
    verdict: String(event),
    userId: logged.visitorEmail !== "N/A" && logged.visitorEmail !== "Not Submitted" ? logged.visitorEmail : "",
    chatId: logged.chatId,
    requestId: String(req.get("x-request-id") || logged.id),
    latencyMs: Date.now() - startMs,
    metadata: { source: logged.source, drive: logged.drive, diagnosticResult: logged.diagnosticResult }
  });
  if (isEventsDbReady()) {
    pushDbTrace(res, {
      targetDb: `EventsDB (${EVENTS_DB_LABEL})`,
      table: "events",
      operation: "INSERT",
      detail: `comm100_webhook (${String(event)})`
    });
  }
  res.json({ status: "success", received: true, logId: logged.id });
});

// Real-Time Database Stats & Storage Info (used by Dashboard)
app.get("/api/db-stats", async (_req, res) => {
  setNoCacheHeaders(res);
  if (!isTestEnv) requireDbReady();
  const pgStats = await getDbStats();
  return res.json({
    ...pgStats,
    eventsDbConnected: isEventsDbReady(),
    eventsDbLabel: EVENTS_DB_LABEL
  });
});

// Real-Time Webhook Logs API (used by Dashboard)
app.get("/api/webhook-logs", async (_req, res) => {
  setNoCacheHeaders(res);
  if (!isTestEnv) requireDbReady();
  if (isDbReady()) {
    return res.json(await listChatSessions());
  }
  res.json(COMM100_LOGS);
});

// Real-Time Tool & API Call Audit Log API
app.get("/api/tool-calls", async (_req, res) => {
  setNoCacheHeaders(res);
  if (!isTestEnv) requireDbReady();
  if (isDbReady()) {
    return res.json(await listToolCalls());
  }
  res.json(TOOL_CALL_LOGS);
});

// Dashboard UI
app.get(["/dashboard", "/admin", "/admin/dashboard", "/tasks"], (_req, res) => {
  setNoCacheHeaders(res);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(
    renderOutlookDashboard({
      backendTargetUrl: BACKEND_TARGET_URL,
      backendPort: PORT,
      comm100PreviewHost: COMM100_PREVIEW_HOST,
      eventsDbLabel: EVENTS_DB_LABEL
    })
  );
});

// Query single case status
app.get("/api/cases/:caseId", async (req, res) => {
  setNoCacheHeaders(res);
  if (!isTestEnv) requireDbReady();
  const found = isDbReady() ? await getDbCase(req.params.caseId) : getCase(req.params.caseId);
  if (!found) return res.status(404).json({ error: "Case not found" });
  res.json(found);
});

// Helpdesk API: List all cases
app.get("/api/cases", async (_req, res) => {
  setNoCacheHeaders(res);
  if (!isTestEnv) requireDbReady();
  if (isDbReady()) {
    return res.json(await listDbCases());
  }
  res.json(listCases());
});

// Helpdesk API: Update status
app.patch("/api/cases/:caseId", async (req, res) => {
  const { status, note, actor } = req.body || {};
  if (!status || typeof status !== "string") return res.status(400).json({ error: "status is required" });
  const normalizedStatus = status.trim().toUpperCase();
  if (!isValidCaseStatus(normalizedStatus)) {
    return res.status(400).json({ error: `Invalid status '${status}'. Expected OPEN, IN_PROGRESS, RESOLVED, or CLOSED.` });
  }

  try {
    if (!isTestEnv) requireDbReady();
    const updated = isDbReady()
      ? await updateDbCaseStatus(
          req.params.caseId,
          normalizedStatus,
          note || "Status updated by Helpdesk",
          actor || "Helpdesk Operator"
        )
      : updateCaseStatus(
          req.params.caseId,
          normalizedStatus,
          note || "Status updated by Helpdesk",
          actor || "Helpdesk Operator"
        );

    if (!updated) return res.status(404).json({ error: "Case not found" });
    res.json(updated);
  } catch (err: any) {
    return res.status(409).json({ error: err?.message || "Invalid status transition" });
  }
});

// Diagnostic & Form Submission Logger
app.post("/api/form-submit-log", (req, res) => {
  console.log(`\n[${new Date().toISOString()}] >>> FORM SUBMITTED FROM BROWSER <<<`);
  console.log(JSON.stringify(req.body, null, 2));
  res.json({ status: "received", timestamp: new Date().toISOString() });
});

app.post("/api/client-log", (req, res) => {
  console.log(`[CLIENT TELEMETRY]`, JSON.stringify(req.body));
  res.json({ ok: true });
});

// Safe test cleanup restricted strictly to synthetic `harness-*` chatId prefixes
app.post("/api/test-cleanup", async (req, res) => {
  const prefix = String(req.body?.prefix || "").trim();
  if (!/^harness-[a-zA-Z0-9_-]{1,64}$/.test(prefix)) {
    return res.status(400).json({
      error: "Invalid cleanup prefix. Must start with 'harness-' (alphanumeric, '-', '_' only)."
    });
  }

  let deletedMemorySessions = 0;
  let deletedMemoryCases = 0;
  for (let i = COMM100_LOGS.length - 1; i >= 0; i -= 1) {
    const entry = COMM100_LOGS[i];
    if (entry.chatId && entry.chatId.startsWith(prefix)) {
      if (entry.ticketId && entry.ticketId !== "N/A" && entry.ticketId !== "DEFLECTED") {
        if (deleteCase(entry.ticketId)) deletedMemoryCases += 1;
      }
      COMM100_LOGS.splice(i, 1);
      deletedMemorySessions += 1;
    }
  }

  let deletedMemoryToolCalls = 0;
  for (let i = TOOL_CALL_LOGS.length - 1; i >= 0; i -= 1) {
    const call = TOOL_CALL_LOGS[i];
    if (call.chatId && call.chatId.startsWith(prefix)) {
      TOOL_CALL_LOGS.splice(i, 1);
      deletedMemoryToolCalls += 1;
    }
  }

  try {
    const dbDeleted = await deleteDbSessionsByPrefix(prefix);
    const eventsDeleted = await deleteEventRowsByChatPrefix(prefix).catch(() => 0);
    return res.json({
      ok: true,
      prefix,
      memory: {
        deletedSessions: deletedMemorySessions,
        deletedToolCalls: deletedMemoryToolCalls,
        deletedCases: deletedMemoryCases
      },
      postgres: dbDeleted,
      eventsDeleted
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Cleanup failed" });
  }
});

// Embedded Playwright Workspace APIs (used by /dashboard -> Simulate Chats)
app.get("/api/playwright/state", (_req, res) => {
  setNoCacheHeaders(res);
  try {
    return res.json(getPlaywrightUiState());
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Failed to load Playwright state" });
  }
});

app.post("/api/playwright/config", (req, res) => {
  try {
    const saved = savePlaywrightUiConfig(req.body || {});
    return res.json({ ok: true, config: saved });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Invalid Playwright configuration" });
  }
});

app.post("/api/playwright/runs/start", (req, res) => {
  try {
    const started = startPlaywrightRun(req.body || {});
    return res.json(started);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Failed to start Playwright run" });
  }
});

app.post("/api/playwright/runs/stop", (_req, res) => {
  return res.json(stopPlaywrightRun());
});

app.post("/api/playwright/runs/:runId/import", (req, res) => {
  try {
    const report = importPlaywrightRun(req.params.runId);
    return res.json(report);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Import failed" });
  }
});

app.get("/api/playwright/runs/:runId/jsonl", (req, res) => {
  try {
    const filePath = resolveSafeRunFile(req.params.runId, "steps.jsonl");
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: "steps.jsonl not found" });
    res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
    return res.sendFile(filePath);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Invalid runId" });
  }
});

app.get("/api/playwright/runs/:runId/videos/:filename", (req, res) => {
  try {
    const filename = req.params.filename;
    if (!/^[a-zA-Z0-9_.-]+\.webm$/.test(filename)) {
      return res.status(400).json({ error: "Invalid video filename" });
    }
    const videoPath = resolveSafeRunFile(req.params.runId, path.join("videos", filename));
    if (!fs.existsSync(videoPath)) return res.status(404).json({ error: "Video not found" });
    res.setHeader("Content-Type", "video/webm");
    return res.sendFile(videoPath);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || "Invalid video path" });
  }
});

app.post("/api/playwright/clear-db", async (_req, res) => {
  try {
    COMM100_LOGS.length = 0;
    TOOL_CALL_LOGS.length = 0;
    clearAllCasesInMemory();
    await truncateAllDbTables();
    await truncateEventsTable().catch(() => {});
    return res.json({ ok: true, message: "Cleared all database tables and reset it_case_seq to 1001." });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || "Database clear failed" });
  }
});

/**
 * Dynamic Catalog & Folders API: /api/catalog
 * Dynamically resolves role-based drives and folders from the database based on employee identity or department.
 * Supports GET & POST for Comm100 Webhooks, AI Agent Functions, and Model Tool Calls.
 */
app.all("/api/catalog", (req, res) => {
  const query = req.query || {};
  const body = req.body || {};
  const emailInput = String(query.email || body.email || query.visitorEmail || body.visitorEmail || "");
  const deptInput = String(query.department || body.department || "");

  const user = getSamlUserByEmail(emailInput);
  const catalog = getDepartmentCatalog(deptInput || user.department);
  const folderList = catalog.folders.filter((f) => f !== "Custom Path...");

  return res.json({
    department: catalog.department,
    employee_name: user.displayName,
    primary_drive: catalog.primary_drive,
    ...(catalog.secondary_drive ? { secondary_drive: catalog.secondary_drive } : {}),
    drives: catalog.drives,
    drive_folders: catalog.drive_folders,
    folders: catalog.folders,
    folder_1: catalog.folders[0] || "",
    folder_2: catalog.folders[1] || "",
    folder_3: catalog.folders[2] || "",
    folder_4: catalog.folders[3] || "",
    default_operation: catalog.default_operation,
    prompt_summary: `For ${catalog.department} Department, available folders are: ${folderList.join(", ")}`
  });
});

/**
 * Dynamic Custom Form Endpoint for Comm100: GET /form/request
 * Comm100 embeds this inside the chat window when using "Custom form from your page".
 * Dynamically resolves user identity (SAML) and populates role-based drives/folders.
 */
app.get("/form/request", (req, res) => {
  const emailParam = String(req.query.email || req.query.visitorEmail || "");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Shared Drive & Folder Access Request</title>
  <!-- Immediate Postmate Handshake Handler with Client Telemetry -->
  <script type="text/javascript">
    var postmateSource = null;
    var postmateParentOrigin = "*";
    var livechatChatId = new URLSearchParams(window.location.search).get("chatId") || "";

    function logClient(action, details) {
      try {
        fetch("/api/client-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: action, chatId: livechatChatId || undefined, details: details, url: window.location.href })
        }).catch(function(){});
      } catch(e){}
    }

    window.addEventListener("error", function(evt) {
      logClient("JS_ERROR", { message: evt.message, filename: evt.filename, lineno: evt.lineno });
    });

    // Listen for all messages from parent
    window.addEventListener("message", function(event) {
      var d = event.data;
      var isPostmate = d && (d.postmate || (typeof d === "string" && d.indexOf("postmate") !== -1));
      if (d && d.model && d.model.variables && d.model.variables["livechat.chatId"]) {
        livechatChatId = String(d.model.variables["livechat.chatId"]);
      }
      logClient("WINDOW_MESSAGE_RECEIVED", { origin: event.origin, data: d });

      if (d && (d.postmate === "handshake" || (typeof d === "string" && d.indexOf('"postmate":"handshake"') !== -1))) {
        logClient("HANDSHAKE_DETECTED", { origin: event.origin });
        postmateSource = event.source;
        postmateParentOrigin = event.origin;

        var reply = {
          postmate: "handshake-reply",
          type: "application/x-postmate-v1+json"
        };

        if (event.source) {
          try { event.source.postMessage(reply, "*"); } catch(e){}
        }
        try { window.parent.postMessage(reply, "*"); } catch(e){}
        try { window.top.postMessage(reply, "*"); } catch(e){}
      }
    });
  </script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    body { background-color: #f8fafc; color: #1e293b; padding: 12px; font-size: 13px; }
    .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.05); }
    .header { margin-bottom: 12px; border-bottom: 1px solid #f1f5f9; padding-bottom: 8px; }
    .title { font-size: 15px; font-weight: 600; color: #0f172a; }
    .badge { display: inline-flex; align-items: center; gap: 4px; background: #e0f2fe; color: #0369a1; padding: 3px 8px; border-radius: 12px; font-size: 11px; font-weight: 500; margin-top: 5px; }
    .form-group { margin-bottom: 10px; }
    label { display: block; font-weight: 500; font-size: 12px; margin-bottom: 3px; color: #334155; }
    label .req { color: #ef4444; }
    select, input[type="text"], input[type="email"], textarea { width: 100%; padding: 7px 9px; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 13px; background: #fff; color: #0f172a; outline: none; transition: border-color 0.15s ease; }
    select:focus, input[type="text"]:focus, input[type="email"]:focus, textarea:focus { border-color: #2563eb; box-shadow: 0 0 0 2px rgba(37,99,235,0.15); }
    textarea { resize: vertical; min-height: 55px; }
    .alert-warning { background: #fffbeb; border: 1px solid #fef3c7; color: #b45309; padding: 6px 8px; border-radius: 6px; font-size: 11px; margin-top: 4px; display: none; }
    .btn-submit { width: 100%; background: #2563eb; color: #fff; border: none; padding: 9px; font-size: 13px; font-weight: 600; border-radius: 6px; cursor: pointer; transition: background-color 0.15s; margin-top: 6px; }
    .btn-submit:hover { background: #1d4ed8; }
    .btn-submit:disabled { background: #94a3b8; cursor: not-allowed; }
    .status-banner { margin-top: 8px; padding: 8px; border-radius: 6px; font-size: 12px; display: none; text-align: center; }
    .status-success { background: #f0fdf4; border: 1px solid #bbf7d0; color: #166534; }
  </style>
</head>
<body>
  <div class="card" id="formContainer">
    <div class="header">
      <div class="title">Shared Drive & Folder Access Request</div>
      <div class="badge" id="userBadge">👤 Enter your corporate email</div>
    </div>
    <form id="accessForm">
      <!-- Dynamic Employee Work Email Input -->
      <div class="form-group">
        <label for="requesterEmail">Employee Work Email <span class="req">*</span></label>
        <input type="email" id="requesterEmail" placeholder="Enter your corporate email" required autocomplete="email" />
        <div id="lookupSpinner" style="display:none; font-size:11px; color:#2563eb; margin-top:4px;">
          ⏳ Fetching authorized shared drives and folders from directory...
        </div>
      </div>

      <!-- Dynamic Shared Drive Selector -->
      <div class="form-group">
        <label for="drive">Shared Drive <span class="req">*</span></label>
        <select id="drive" required>
          <option value="" disabled selected>-- Enter email first to load drives --</option>
        </select>
      </div>

      <!-- Dynamic Target Folder Selector -->
      <div class="form-group">
        <label for="folderSelect">Target Folder <span class="req">*</span></label>
        <select id="folderSelect" required>
          <option value="" disabled selected>-- Select a drive first --</option>
        </select>
        <input type="text" id="folderManual" placeholder="e.g. /CustomFolder or \\\\server\\share" style="display:none; margin-top: 4px;" />
        <div id="oDriveAlert" class="alert-warning">
          ⚠️ <strong>Notice:</strong> Drive letter 'O:' platform is UNCONFIRMED. Path must be resolved before automated remediation.
        </div>
      </div>

      <!-- Affected Operation -->
      <div class="form-group">
        <label for="operation">Affected Operation <span class="req">*</span></label>
        <select id="operation" required>
          <option value="" disabled selected>-- Select Operation --</option>
          <option value="Write (Edit files)">Write (Edit files)</option>
          <option value="Read (View files)">Read (View files)</option>
          <option value="Save (Create new files)">Save (Create new files)</option>
          <option value="List (Browse contents)">List (Browse contents)</option>
        </select>
      </div>

      <!-- Access Symptom -->
      <div class="form-group">
        <label for="symptom">Access Symptom <span class="req">*</span></label>
        <select id="symptom" required>
          <option value="" disabled selected>-- Select Symptom --</option>
          <option value="Access Denied">Access Denied / Error 0x80070005</option>
          <option value="Folder Not Visible">Folder Not Visible / Missing</option>
          <option value="Cannot Open">Cannot Open Folder</option>
          <option value="Cannot Save or Edit">Cannot Save or Edit Files</option>
          <option value="Other">Other</option>
        </select>
      </div>

      <!-- Issue Description (Zero hardcoding) -->
      <div class="form-group">
        <label for="description">Issue Description <span class="req">*</span></label>
        <textarea id="description" required placeholder="Describe what happens or paste the exact error message..."></textarea>
      </div>

      <button type="submit" class="btn-submit" id="submitBtn">Submit Request</button>
      <div id="statusBanner" class="status-banner status-success">
        ✅ <strong>Request Submitted to Comm100!</strong><br />
        <span style="font-size:11px;">If this form window remains open in the preview pane, click the <strong>✕</strong> icon at the top right to view the diagnostic results in chat.</span>
      </div>
    </form>
  </div>

  <script>
    const requesterEmailInput = document.getElementById('requesterEmail');
    const userBadge = document.getElementById('userBadge');
    const driveSelect = document.getElementById('drive');
    const folderSelect = document.getElementById('folderSelect');
    const folderManual = document.getElementById('folderManual');
    const oDriveAlert = document.getElementById('oDriveAlert');
    const statusBanner = document.getElementById('statusBanner');
    const submitBtn = document.getElementById('submitBtn');
    const lookupSpinner = document.getElementById('lookupSpinner');

    var cachedDriveFolders = {};

    // Dynamic Database Lookup for any employee (supports N users)
    async function fetchUserCatalog(email) {
      if (!email || email.indexOf('@') === -1) return;
      if (lookupSpinner) lookupSpinner.style.display = 'block';
      userBadge.textContent = "⏳ Looking up permissions from directory...";

      try {
        const chatParam = livechatChatId ? ('&chatId=' + encodeURIComponent(livechatChatId)) : '';
        const res = await fetch('/api/catalog?email=' + encodeURIComponent(email.trim()) + chatParam);
        const data = await res.json();
        if (lookupSpinner) lookupSpinner.style.display = 'none';

        userBadge.textContent = "👤 " + (data.employee_name || email) + " (" + (data.department || "Company") + ")";
        
        cachedDriveFolders = data.drive_folders || {};

        // Dynamically populate drives from the database response
        driveSelect.innerHTML = '';
        const drivesList = data.drives || [data.primary_drive || "Finance Share (M365)"];
        drivesList.forEach(function(dName, idx) {
          const opt = document.createElement('option');
          opt.value = dName;
          opt.textContent = dName;
          if (idx === 0) opt.selected = true;
          driveSelect.appendChild(opt);
        });

        updateFolderOptions();
      } catch (err) {
        if (lookupSpinner) lookupSpinner.style.display = 'none';
        userBadge.textContent = "👤 " + email;
      }
    }

    function updateFolderOptions() {
      const selectedDrive = driveSelect.value;
      const folders = cachedDriveFolders[selectedDrive] || ["/Reports", "/Invoices", "Custom Path..."];
      folderSelect.innerHTML = '';

      folders.forEach(function(f, index) {
        const opt = document.createElement('option');
        opt.value = f;
        opt.textContent = f;
        if (index === 0) opt.selected = true;
        folderSelect.appendChild(opt);
      });

      if (selectedDrive.indexOf("O:") !== -1) {
        oDriveAlert.style.display = 'block';
      } else {
        oDriveAlert.style.display = 'none';
      }
      checkCustomFolder();
    }

    function checkCustomFolder() {
      if (folderSelect.value === 'Custom Path...') {
        folderManual.style.display = 'block';
        folderManual.required = true;
      } else {
        folderManual.style.display = 'none';
        folderManual.required = false;
      }
    }

    // Auto-fetch from database when employee email changes
    var debounceTimer = null;
    requesterEmailInput.addEventListener('input', function() {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(function() {
        fetchUserCatalog(requesterEmailInput.value);
      }, 400);
    });
    requesterEmailInput.addEventListener('change', function() {
      fetchUserCatalog(requesterEmailInput.value);
    });
    driveSelect.addEventListener('change', updateFolderOptions);
    folderSelect.addEventListener('change', checkCustomFolder);

    // Initial load: only auto-populate if explicitly passed via query param
    var urlParams = new URLSearchParams(window.location.search);
    var initialEmail = urlParams.get('email') || urlParams.get('visitorEmail') || "${emailParam}";
    if (initialEmail && initialEmail.indexOf('@') !== -1) {
      requesterEmailInput.value = initialEmail;
      fetchUserCatalog(initialEmail);
    }

    // Direct Postmate Emit Function
    function emitToComm100(name, data) {
      var msg = {
        postmate: "emit",
        type: "application/x-postmate-v1+json",
        value: { name: name, data: data }
      };

      if (postmateSource) {
        try { postmateSource.postMessage(msg, "*"); } catch(e){}
      }
      try { window.parent.postMessage(msg, "*"); } catch(e){}
      try { window.top.postMessage(msg, "*"); } catch(e){}
    }

    document.getElementById('accessForm').addEventListener('submit', function(e) {
      e.preventDefault();

      const requesterEmail = requesterEmailInput.value;
      const driveVal = driveSelect.value;
      const folderVal = folderSelect.value === 'Custom Path...' ? folderManual.value : folderSelect.value;
      const operationVal = document.getElementById('operation').value;
      const symptomVal = document.getElementById('symptom').value;
      const descriptionVal = document.getElementById('description').value;

      console.log("[Custom Form] Submitting:", { requesterEmail, driveVal, folderVal, operationVal, symptomVal, descriptionVal });

      // Immediate UI update
      submitBtn.disabled = true;
      submitBtn.textContent = "Transmitting to Comm100 Bot...";

      // Send telemetry ping to backend server
      try {
        fetch("/api/form-submit-log", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chatId: livechatChatId || undefined, requesterEmail, driveVal, folderVal, operationVal, symptomVal, descriptionVal })
        }).catch(function(){});
      } catch (ex) {}

      const summaryText = "Requester: " + requesterEmail + "\\n" +
                          "Shared Drive: " + driveVal + "\\n" +
                          "Folder: " + folderVal + "\\n" +
                          "Operation: " + operationVal + "\\n" +
                          "Symptom: " + symptomVal + "\\n" +
                          "Description: " + descriptionVal;

      // 1. Set bot variables in Comm100 with both cases (Drive and drive, etc.)
      const variablesList = [
        { name: "Drive", value: driveVal },
        { name: "drive", value: driveVal },
        { name: "Folder", value: folderVal },
        { name: "folder", value: folderVal },
        { name: "Operation", value: operationVal },
        { name: "operation", value: operationVal },
        { name: "Symptom", value: symptomVal },
        { name: "symptom", value: symptomVal },
        { name: "Description", value: descriptionVal },
        { name: "description", value: descriptionVal },
        { name: "Email", value: requesterEmail },
        { name: "email", value: requesterEmail }
      ];

      variablesList.forEach(function(item) {
        emitToComm100("setValue", { key: "bot.variable", value: item });
        try {
          if (window.BotJavaScriptSDK && typeof window.BotJavaScriptSDK.set === "function") {
            window.BotJavaScriptSDK.set("bot.variable", item);
          }
        } catch (err) {}
      });

      // 2. Submit form event to Comm100 Chatbot
      emitToComm100("bot.sendForm.submit", summaryText);
      try {
        if (window.BotJavaScriptSDK && typeof window.BotJavaScriptSDK.do === "function") {
          window.BotJavaScriptSDK.do("bot.sendForm.submit", summaryText);
        }
      } catch (err) {}

      // 3. Close the form view automatically as COMPLETED (NOT cancelled)
      setTimeout(function() {
        emitToComm100("bot.sendForm.close", {});
        try {
          if (window.BotJavaScriptSDK && typeof window.BotJavaScriptSDK.do === "function") {
            window.BotJavaScriptSDK.do("bot.sendForm.close");
          }
        } catch (err) {}
      }, 250);
    });
  </script>

  <!-- Official Comm100 Bot JavaScript SDK Loader -->
  <script type="text/javascript">
    var url = "https://vue.comm100.com/visitorside/js/botJavaScriptSDK.js";
    var BotJavaScriptSDK = BotJavaScriptSDK || {};
    BotJavaScriptSDK.onReady = function() {
      console.log("[Comm100 Bot SDK] Initialized and ready.");
    };
    (function (t) {
      function e(e) {
        var a = document.createElement("script"),
            c = document.getElementsByTagName("script")[0];
        a.type = "text/javascript";
        a.async = true;
        a.src = e;
        c.parentNode.insertBefore(a, c);
      }
      e(url);
      setTimeout(function () {
        t.loaded || e(url);
      }, 5000);
    })(BotJavaScriptSDK);
  </script>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(html);
});

if (!isTestEnv) {
  Promise.all([initDb(), initEventsDb()])
    .then(() => {
      app.listen(PORT, () => {
        console.log(`[Comm100 Backend] Server listening on ${BACKEND_TARGET_URL} (port ${PORT})`);
      });
    })
    .catch((err) => {
      console.error("[Startup Fatal] Required database initialization failed:", err?.message || err);
      process.exit(1);
    });
}

export default app;

