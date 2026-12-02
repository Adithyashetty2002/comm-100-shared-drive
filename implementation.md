# Implementation Plan: Comm100 Shared-Drive & Folder Access POC

## Overview & Architecture

This implementation delivers a fully functional, end-to-end Proof of Concept (POC) for **Shared-Drive & Folder Access Issues** (SOW Use Case 2, Section 4.5).
- **Frontend / Employee Interface**: Comm100 Live Chat widget via Third-Party Bot Webhook.
- **Backend / Orchestrator**: Node.js / Express / TypeScript REST API service with deterministic state machine and in-memory/JSON datastore.
- **Identity & SSO Simulation**: Mock SAML claims engine resolving "who is what" (identity, role, department, groups).
- **Resource & Permission Simulation**: Mock Samba/SMB ACL engine for network file shares (`O:` drive) plus SharePoint and Google Drive.
- **Admin / Helpdesk Interface**: Helpdesk queue API endpoints ready for Retool integration.
- **API-Controlled Architecture**: Every single screen transition (initial form display, form submission, echoing the user's exact description in chat, diagnostic calculation, and ticket creation) is 100% driven by backend API calls. Zero hardcoded flows in Comm100.
- **Execution Boundary**: Pure cloud-compatible REST API / Webhook. Zero Python, zero PowerShell, zero client-side endpoint executables (strictly adhering to SOW Section 5).

```mermaid
flowchart TD
    subgraph Employee [Employee Interaction Layer]
        U[Corporate Employee] -->|Types issue in chat| C100[Comm100 Live Chat Widget]
        C100 -->|Renders interactive form| U
        U -->|Submits form| C100
        U -->|Clicks Confirm| C100
        U -->|Asks for ticket status| C100
    end

    subgraph Tunnel [Secure Public Ingress]
        C100 -->|HTTPS POST webhook events| CF[Cloudflare Tunnel / Public HTTPS]
        CF --> SVR[Node.js Webhook Server :3000]
    end

    subgraph Backend [Backend Orchestration Layer]
        SVR --> Router[Webhook Event Dispatcher]
        Router --> SM[Session & State Machine]
        SM --> FormGen[Dynamic Form Generator]
        SM --> Diag[Simulated Diagnostic Engine]
        SM --> Approval[Policy Auto-Approval Engine]
        SM --> CaseMgr[Idempotent Case Manager]
    end

    subgraph Data [Mock Datastore & Security Models]
        SM --> SAML[(Mock SAML Identity Store)]
        SM --> SambaACL[(Mock Samba/SMB ACLs & Cloud Drives)]
        CaseMgr --> Cases[(Case & Audit History Datastore)]
    end

    subgraph Helpdesk [Helpdesk & Admin Layer]
        Cases --> RetoolAPI[Helpdesk REST Endpoints]
        RetoolAPI --> RetoolApp[Retool Helpdesk UI]
    end
```

---

## Plain-English User & Data Flow

1. **Intake Event**: Employee types *"I cannot access my shared drive"* in Comm100 chat.
2. **Webhook Trigger**: Comm100 fires a webhook POST request (`Question Asked`) to our server.
3. **Form Generation**: Backend recognises the intent, resolves the requester's mock SAML identity, dynamically queries available drives (Finance Share, HR Docs, O: Drive), and replies with a native in-chat form payload (`"type": "form"`).
4. **Employee Input**: Comm100 renders the form inside chat. The employee chooses the drive, inputs/selects the folder, picks the symptom (*"Access Denied"*), and submits.
5. **API-Driven Validation & Description Echo**: Backend receives `Form Submitted` webhook API call. It extracts all submitted fields: selected drive, folder path, access symptom, affected operation, and the user's exact entered description. The backend queries mock Samba/SMB ACLs to determine the diagnostic result (e.g. `CONFIRMED_DENIAL`). The API returns a formatted Review Summary card directly into chat that echoes the user's exact entered description, folder details, and diagnostic findings, alongside `[Edit]` and `[Confirm & Submit]` action buttons.
6. **API-Driven Auto-Approval & Case Creation**: Employee clicks **Confirm & Submit**, triggering another webhook API call. The backend applies policy auto-approval, generates an idempotent ticket ID (e.g. `DRV-1001`), persists it in the database, and returns the confirmation message into the chat.
7. **Helpdesk Lifecycle**: Helpdesk views the ticket and diagnostic findings via the API / Retool. They update notes and change status to `RESOLVED`.
8. **Live Status Check**: Employee later types *"What is the status of DRV-1001?"* in Comm100. Backend queries the case store and immediately outputs the latest status.

---

## Assumptions & Boundaries

1. **No Real Directory Mutations**: All permissions, users, and drive lookups are simulated against deterministic mock data. No real Active Directory or M365 tenants are modified.
2. **Drive Ambiguity**: `O:` drive is treated as a Samba/SMB network file share with platform `UNCONFIRMED` per SOW Section 4.5.
3. **No Python / No Client-Side Executables**: The backend is implemented in Node.js / TypeScript.
4. **Idempotency**: All ticket creation requests include an idempotency key to prevent double submissions from network retries.

---

## Acceptance Criteria per Task

- **Task 1 (Project Scaffold)**:
  - *Pass*: Node.js project initialized with TypeScript, Express, and mock data models for SAML identities and Samba ACLs.
- **Task 2 (Webhook Endpoint & Echo)**:
  - *Pass*: `POST /api/chat/events` accepts Comm100 payloads, parses `chatId`, and returns valid Comm100 response JSON displaying text in chat.
- **Task 3 (Public Tunnel & Live Comm100 Verification)**:
  - *Pass*: Public HTTPS URL generated via `cloudflared`, successfully reachable by Comm100 webhook calls.
- **Task 4 (Dynamic In-Chat Form Payload)**:
  - *Pass*: Bot responds with a native Comm100 `"type": "form"` card containing drive options, folder input, symptoms, and description.
- **Task 5 (API-Driven Form Submission & Description Echo)**:
  - *Pass*: Comm100 sends form submission webhook API call; backend receives entered fields, extracts the user's exact description, queries Samba ACLs, and returns an API response displaying the user's description, folder context, and diagnostic result with Edit/Submit buttons.
- **Task 6 (Idempotent Case Creation & Status Query)**:
  - *Pass*: Clicking Confirm creates ticket `DRV-XXXX` with status `OPEN`. Querying the ticket in chat returns live case details.
- **Task 7 (Helpdesk API & Retool Specification)**:
  - *Pass*: `GET /api/mock/cases` and `PATCH /api/mock/cases/:caseId` allow updating status, which immediately reflects in chat.

---

## Addendum: Remote PostgreSQL `events` Telemetry (`shared_drive_db`)

### Overview
Connect the backend to the remote PostgreSQL `shared_drive_db` (`192.168.0.114:5432`) as a second, isolated `pg.Pool` (`src/db/eventsDb.ts`) using `.env` credentials (`SHARED_DRIVE_HOST`, `SHARED_DRIVE_PORT`, `SHARED_DRIVE_DB`, `SHARED_DRIVE_USER`, `SHARED_DRIVE_PASSWORD`). Existing local PostgreSQL persistence (`DATABASE_URL` in `src/db/postgres.ts`) and all existing HTTP endpoints remain untouched.

```mermaid
flowchart LR
    Routes["Existing Routes (/api/diagnose, /api/resolve, /api/cases, /api/comm100-webhook)"] --> Resp["Immediate HTTP Response"]
    Routes -->|"fire-and-forget logEvent()"| EventsPool["Isolated pg.Pool (shared_drive_db @ 192.168.0.114:5432)"]
    EventsPool -->|"2s connect/statement timeout, errors caught"| EventsTbl[("public.events")]
    LocalPool["Existing pg.Pool (DATABASE_URL)"] -.->|"untouched"| Routes
```

### Plain-English Flow
1. At startup, `initEventsDb()` reads `SHARED_DRIVE_*` variables from `process.env` or `.env`, creates an isolated `pg.Pool` with short timeouts (`connectionTimeoutMillis: 2000`, `statement_timeout: 2000`), and runs `SELECT 1` without failing server startup if the remote DB is unreachable.
2. When requests finish (via the existing telemetry `res.on("finish")` hook) or access evaluations / case resolutions occur (`/api/diagnose`, `/api/resolve`, `/api/cases`, `/api/comm100-webhook`), `logEvent()` dispatches an asynchronous, non-throwing `INSERT INTO events (...)` call.
3. Any remote database error is caught and logged to `stderr` so existing route responses and latency are unaffected.

### Assumptions & Boundaries
- `public.events` already exists in `shared_drive_db` with columns `(id, timestamp, service, event_type, verdict, user_id, chat_id, request_id, latency_ms, metadata)` where `id` and `timestamp` have server defaults (`nextval('events_id_seq')`, `now()`).
- Existing `DATABASE_URL` (`comm100_shared_drive`) stays intact and separate.
- No hardcoded secrets; `.env` stores credentials (gitignored) and `.env.example` stores placeholders only.

### Acceptance Criteria
- **Task 8.1 (Env & Shared Reader)**: `.env` and `.env.example` define `SHARED_DRIVE_*` variables; `src/db/env.ts` provides a single shared env reader used by both `postgres.ts` and `eventsDb.ts`.
  - *Pass*: Zero hardcoded passwords in source; `tsc --noEmit` passes.
- **Task 8.2 (Isolated Events DB Module)**: `src/db/eventsDb.ts` connects to `shared_drive_db` with 2s timeouts and exposes non-throwing `logEvent()` + `insertEventRow()`.
  - *Pass*: Remote DB failure logs a warning without throwing or delaying responses.
- **Task 8.3 (Server Instrumentation)**: `src/server.ts` logs `http_request`, `access_eval`, `case_deflected`, `case_created`, and `comm100_webhook` events to `events` without altering any existing endpoint path, status code, or response payload.
  - *Pass*: All existing smoke tests pass and new `eventsDb` safety tests pass.
- **Task 8.4 (Live Row Verification)**: Verify at least one test row inserts into `public.events` on `192.168.0.114:5432/shared_drive_db` and query it back via `psql`.
  - *Pass*: `SELECT` confirms inserted row with expected columns.

---

## Addendum 2: Reusable Playwright Browser & Evaluation Harness (Large Tier)

### Overview & Architecture

Implements a reusable, high-scale Playwright (`playwright-core` + system `/opt/google/chrome/google-chrome`) test and evidence-capture harness for the Comm100 Shared-Drive & Folder Access POC (`http://localhost:3000` by default, with `--target-url` override).

- **Two Browser Surfaces + Webhook Simulation**:
  1. **Employee Form (`/form/request`)** embedded in a lightweight Comm100 Postmate parent test frame (or standalone) to drive SAML email lookup (`/api/catalog`), drive/folder selection, `O:` drive caveat, custom path validation, form cancellation, and Postmate `bot.variable` / `bot.sendForm.submit` / `bot.sendForm.close` emissions.
  2. **Bot Webhook Steps (`/api/diagnose`, `/api/resolve`, `/api/comm100-webhook`)** correlated by synthetic `harness-<runId>-...` `chatId` and `x-request-id` (explicitly marked `observed` at HTTP/DB boundaries and `inferred` where Comm100 widget rendering is simulated locally).
  3. **Helpdesk Dashboard (`/dashboard`)** to inspect live session queues (`panel1`), search/filter streams (`panel2`), 5 per-session tabs (`panel3`), and drive ticket lifecycle transitions (`OPEN -> IN_PROGRESS -> RESOLVED -> CLOSED`) via `PATCH /api/cases/:caseId` (`X-Caller: dashboard-ui`) plus verify terminal `CLOSED` lock (`409` / disabled controls).
- **Safe Live DB Cleanup**: Adds `POST /api/test-cleanup` (and `cleanupHarnessSessions()` in `src/db/postgres.ts` + `src/db/eventsDb.ts` + in-memory stores) strictly restricted to `prefix` starting with `harness-` so live runs against `http://localhost:3000` + PostgreSQL leave zero residual test rows when cleanup is enabled.

```mermaid
flowchart TD
    CLI["Harness CLI / Runner (harness/cli.ts)"] --> Gen["Seeded Scenario Generator (v1 Fixtures)"]
    CLI --> Pool["Bounded Worker Pool (N concurrent browser.newContext)"]
    Pool --> Form["/form/request (Postmate Host + Chrome)"]
    Pool --> BotAPI["/api/diagnose, /api/resolve, /api/comm100-webhook"]
    Pool --> Dash["/dashboard (3-Panel Helpdesk UI)"]
    Form --> Redact["Redaction & Masking Pipeline"]
    BotAPI --> Redact
    Dash --> Redact
    Redact --> Store["Incremental Writers: manifest.json, sessions.jsonl, steps.jsonl"]
    Store --> Importer["Dry-Run Evaluation Importer & Qualification Reporter"]
    CLI -->|"--cleanup (harness-* prefix only)"| Cleanup["POST /api/test-cleanup -> PG + Memory"]
```

### Plain-English Flow

1. **Pre-Flight & Stage Gate**: Harness loads config (`harness.config.example.json` + CLI flags), verifies `http://localhost:3000/api/health` (or `--target-url`), enforces stage limits (`--confirm-scale` required above 100 live sessions), and initializes `artifacts/runs/<runId>/manifest.json`.
2. **Seeded Scenario Expansion**: `scenarioGenerator.ts` expands versioned fixtures (`harness/scenarios/v1/scenarios.json`) using a deterministic PRNG (`mulberry32`) across personas, drives, folders, symptoms, phrasings, and follow-up branches while tracking `scenarioId` coverage separately from `variationId`.
3. **Isolated Context Execution**: Each attempt gets a fresh `browser.newContext()` with network request/response listeners, console/pageerror listeners, and optional Playwright tracing. Sensitive headers (`authorization`, `cookie`, `set-cookie`, `x-api-key`, `cf-connecting-ip`, `x-forwarded-for`), IPs, and non-`.test` emails are redacted; DOM email/IP/token fields are masked prior to screenshots/traces.
4. **Timeout Ambiguity & Resume**: If a mutating step times out, the runner queries `/api/cases`, `/api/webhook-logs`, and `/api/tool-calls` to check whether the mutation landed, records `captureStatus: "timed_out"` with `ambiguity.mayHaveTakenEffect`, and writes incrementally to `steps.jsonl` / `sessions.jsonl`. On `--resume <runId>`, completed attempts are skipped and interrupted ones are linked via `previousAttemptId`.
5. **Cleanup & Evaluation Import**: Optional cleanup deletes only `harness-<runId>-` records. `importer.ts` dry-run imports `manifest.json` + `sessions.jsonl` + `steps.jsonl`, deduplicates by `(attemptId, stepId)`, verifies round-trip fidelity (order, nulls, provenance, `evaluatorOutput: null`), and emits the qualification report.

### Assumptions & Boundaries

- **Browser Engine**: Uses `playwright-core` with `/opt/google/chrome/google-chrome` (fallback to `CHROME_PATH` env var).
- **Live vs In-Process**: Tests (`tests/harness.test.ts`) spin up an isolated in-process Express server (`NODE_ENV=test` / random port) for deterministic CI/sandbox verification of isolation, ordering, correlation, deduplication, and timeout recovery. Live qualification runs target `http://localhost:3000` with `BypassSandbox` / host network access and `harness-` prefix isolation.
- **No LLM Judging in Capture**: `evaluatorOutput` is persisted as `null` in `steps.jsonl`; capture and import remain strictly separate from model judging.
- **Strict Constraints**: Zero Python, no mention of excluded tools, no `git commit` / `git push`.

### Acceptance Criteria

- **Task 9.1 (Dependency & Schema)**: `playwright-core` added to `devDependencies`; versioned `v1` evidence schema, redaction module, and `harness.config.example.json` typecheck cleanly.
  - *Pass*: `npm run typecheck` passes with 0 errors.
- **Task 9.2 (Live Single-Step Capture & Cleanup Endpoint)**: `POST /api/test-cleanup` safely removes only `harness-*` rows; one authorized smoke session executes against `http://localhost:3000` and captures `manifest.json`, `sessions.jsonl`, and `steps.jsonl` with real DOM + network + DB evidence.
  - *Pass*: 1-session smoke run exits 0, produces valid artifacts, and distinguishes `observed` vs `inferred` correlations.
- **Task 9.3 (Versioned Scenarios & Generator)**: Fixtures cover routine deflection, ticket lifecycle, `O:` ambiguity, custom path validation, invalid input/409 recovery, denial/idempotency, cancellation, and multi-step persona/drive switching.
  - *Pass*: Generator produces deterministic seeded plans across all categories with distinct `scenarioId` vs `variationId`.
- **Task 9.4 (Scale Runner, Resume, Budget & Redaction)**: Bounded workers, isolated contexts, incremental JSONL writes, budget/error-rate circuit breakers, timeout ambiguity detection, and screenshot/trace masking work end-to-end.
  - *Pass*: Stage 1 (1 session) and Stage 2 (20 sessions) qualify cleanly on live `http://localhost:3000`, and Stage 3 (100+ sessions) validates scale/resume/cleanup without data loss.
- **Task 9.5 (Dry-Run Importer & Automated Tests)**: Dry-run importer verifies round-trip fidelity and generates qualification reports; automated tests verify isolation, ordering, correlation, deduplication, and timeout recovery.
  - *Pass*: `npm test` passes all existing + new harness unit/integration tests; importer report separates transport, behavior, and verified downstream effects.

---

## Addendum 3: Embedded Playwright Configuration & Simulation Workspace in `/dashboard` (Standard Tier)

### Overview & Architecture

Integrates **Simulate Chats (Playwright)** directly inside `/dashboard` (`panel1` -> `Workspace -> Simulate Chats`, no separate URL) matching the user's reference layout (`media_1796125685572_44a2bd51.jpg`), with sequential one-by-one browser execution (`concurrency = 1`, `slowMo = 150ms`, single calm browser window without flashing multiple popups).

```mermaid
flowchart LR
    Nav["/dashboard panel1: Workspace -> Simulate Chats"] --> UI["Embedded Configure Chat Batch + Simulation Runs Table"]
    UI -->|"GET /api/playwright/state"| Svr["Express API (src/server.ts)"]
    UI -->|"POST /api/playwright/runs/start & stop"| Child["Child Process: tsx harness/cli.ts (Sequential 1x)"]
    UI -->|"POST /api/playwright/runs/:runId/import"| Imp["harness/importer.ts"]
    UI -->|"GET /api/playwright/runs/:runId/videos/:file"| Videos["artifacts/runs/<runId>/videos/*.webm"]
    UI -->|"POST /api/playwright/clear-db"| ClearDB["PostgreSQL + EventsDB + In-Memory Reset"]
```

### Plain-English Flow

1. User opens `http://localhost:3000/dashboard` and clicks **Simulate Chats** under **Workspace** in the left navigation (`panel1`) — no separate URL.
2. In **Configure Chat Batch**, the user configures:
   - `Chats to Run` (default `1`), `Slow-Mo (ms)` (default `150`ms for slow, watchable execution), `Pace Between Chats (ms)` (default `1000`ms), `Execution Mode` (`Live Comm100 Chatbot (Visible Browser)`, `Live Comm100 Chatbot (Headless)`, or `Local Form + Webhook + Dashboard`), `Scenario Mix` (`All Scenarios (Success + Errors)` or individual `SCN-001`–`SCN-008`), `Parallel Browsers` (defaults to **`1`** — strictly one chat after another), `Seed`, `Stop After Errors`, `Record Video (.webm)`, `Screenshots`, and `Confirm Scale (>100)`.
3. Clicking **Start Simulated Chat(s)** spawns `tsx harness/cli.ts` with those exact settings; when `concurrency === 1` and `headed === true`, `comm100PreviewDriver.ts` reuses one visible browser window (clearing cookies/storage between chats) so it never steals focus or floods the screen.
4. **View Simulated Chats in Explorer** switches directly back to `All Chats` in `/dashboard`. **Simulation Runs** lists every run with `Status`, `Chats`, `Steps`, `Ambiguous`, `Started`, `Resume`, `Report / JSONL`, and inline `.webm` video playback, plus **Clear DB**.

### Acceptance Criteria

- **Task 13.1 (Embedded `/dashboard` Workspace UI)**: `panel1` includes `Workspace -> Simulate Chats`; clicking it renders `Configure Chat Batch`, `Start Simulated Chat(s)`, `View Simulated Chats in Explorer`, `Clear DB`, live progress/logs, and `Simulation Runs` table inside `/dashboard` without leaving the URL.
  - *Pass*: `tsc --noEmit` passes; `/dashboard` renders `Simulate Chats (Playwright)` with default `Parallel Browsers = 1` and `Slow-Mo = 150ms`.
- **Task 13.2 (Sequential Single-Window Driver & Backend Routes)**: `comm100PreviewDriver.ts` reuses one browser context/window when `concurrency === 1` (clearing cookies/localStorage/sessionStorage per chat); `src/server.ts` serves `/api/playwright/*` (`skipTelemetry` excluded) safely.
  - *Pass*: `npm run typecheck` and `npm test` pass with new `/api/playwright/*` API & path-traversal tests.




---

## Addendum 4: Complete Engineering & Manager Documentation Suite

- Created `README.md`, `architecture.md`, `design.md`, `problems_and_solutions.md`, `docs/code-map.md`, `docs/schema.md`, `docs/EXECUTIVE_BRIEF.md`, and `docs/RUNBOOK.md`.
- Updated `HANDOFF.md`, `docs/DATABASE_ER_DIAGRAM.md` (added `http_meta`, `db_trace`, and `shared_drive_db.events`), `implementation.md`, and `task_list.md`.
- Verified every documented route, schema column, file path, and metric directly against the repository codebase.

---

## Addendum 5: Zero-Fallback Strict Mode & Environment-Driven Configuration (Standard Tier)

### Overview & Architecture

Removes all silent runtime fallbacks (in-memory DB fallbacks, hardcoded host/port/URL/path defaults) and moves all runtime configuration assumptions into `.env` (with placeholders in `.env.example`). Any missing required environment variable or unreachable PostgreSQL database causes immediate **fail-fast** startup/operation failure instead of silently degrading.

```mermaid
flowchart TD
    Env[".env (Required Runtime Config)"] -->|"Strict requireEnv() (fail-fast)"| Boot["Startup Gate (src/server.ts & harness)"]
    Boot -->|"1. Validate all required env keys"| Fail1["Missing key -> throw / exit(1)"]
    Boot -->|"2. Connect DATABASE_URL (comm100_shared_drive)"| Fail2["PG unreachable -> exit(1) (no memory fallback)"]
    Boot -->|"3. Connect SHARED_DRIVE_* (shared_drive_db.events)"| Fail3["EventsDB unreachable -> exit(1) (no silent disable)"]
    Boot -->|"All connections healthy"| Ready["Express API + /dashboard + Harness Ready"]
    Ready -->|"All reads/writes & idempotency"| PG[("PostgreSQL Only")]
```

### Audit of Fallbacks & Hardcoded Assumptions Found

1. **Database / In-Memory Fallbacks (`src/db/postgres.ts`, `src/db/eventsDb.ts`, `src/server.ts`, `src/dashboardHtml.ts`):**
   - `postgres.ts`: Returns `false` and logs warning if `DATABASE_URL` is missing/unreachable; query functions silently return `[]` / `undefined` / `{ storageMode: "in-memory" }`.
   - `eventsDb.ts`: Silently disables remote telemetry if `SHARED_DRIVE_*` is incomplete or unreachable.
   - `server.ts`: Falls back to `COMM100_LOGS`, `TOOL_CALL_LOGS`, and `caseStore.ts` whenever `!isDbReady()`; `handleResolveOrCreateCase()` checks `COMM100_LOGS` instead of querying `it_cases` by `chat_id`; `/api/db-stats` exposes `inMemoryFallback`.
2. **Hardcoded Runtime Assumptions in Code (to move into `.env` & `.env.example`):**
   - `PORT` (`3000` in `src/server.ts`)
   - `BACKEND_TARGET_URL` (`http://localhost:3000` in `src/server.ts`, `src/dashboardHtml.ts`, `harness/uiController.ts`, `harness.config.example.json`)
   - `SHARED_DRIVE_HOST` (`192.168.0.114` hardcoded in `src/db/eventsDb.ts`, `src/server.ts`, `src/dashboardHtml.ts`), `SHARED_DRIVE_PORT` (`5432` in `eventsDb.ts`, `postgres.ts`, `scripts/clearDb.ts`), `EVENTS_SERVICE_NAME` (`comm100-shared-drive-poc` in `eventsDb.ts`)
   - `COMM100_PREVIEW_URL` (`DEFAULT_COMM100_PREVIEW_URL` in `harness/comm100PreviewDriver.ts`, `harness/cli.ts`, `harness/uiController.ts`, and `dash15.comm100.io` label in `src/dashboardHtml.ts`)
   - `CHROME_EXECUTABLE_PATH` (`/opt/google/chrome/google-chrome`), `DISPLAY` (`:10.0`), `HARNESS_ARTIFACTS_DIR` (`artifacts/runs`), `HARNESS_SCENARIOS_FILE` (`harness/scenarios/v1/scenarios.json`), `HARNESS_SEED` (`4201`), `HARNESS_CONCURRENCY` (`1`), `HARNESS_SLOW_MO_MS` (`150`), `HARNESS_PACE_MS` (`1000`), `HARNESS_STEP_TIMEOUT_MS` (`15000`), `HARNESS_SESSION_TIMEOUT_MS` (`60000`), `HARNESS_RUN_BUDGET_MS` (`600000`), `HARNESS_STOP_AFTER_ERRORS` (`3`), `HARNESS_MAX_ERROR_RATE` (`0.25`), `HARNESS_MAX_THROTTLE_COUNT` (`5`)

### Plain-English Flow

1. **Strict Env Loader (`src/db/env.ts`):** Add `requireEnvValue(key)` and `requireEnvInt(key)` (reads `process.env` or `.env`, throws immediately if missing/empty/non-numeric).
2. **Fail-Fast Databases (`src/db/postgres.ts`, `src/db/eventsDb.ts`, `src/server.ts`):**
   - Outside `NODE_ENV=test`, `initDb()` and `initEventsDb()` throw/exit on missing credentials or connection failure — no in-memory storage fallback.
   - `server.ts` routes query PostgreSQL exclusively (`requireDbReady()`) including `getDbCaseByChatId(chatId)` for idempotency, and remove `inMemoryFallback` from `/api/db-stats`.
   - Note on `NODE_ENV=test`: clarify with user whether automated tests (`tests/harness.test.ts` / `tests/api.smoke.test.ts`) should continue running isolated in-process under `NODE_ENV=test` OR require a real PostgreSQL test connection.
3. **Move All Assumptions to `.env` & `.env.example`:** Populate `.env` (and placeholders in `.env.example`) with every runtime config key above and update `server.ts`, `dashboardHtml.ts`, `scripts/clearDb.ts`, and `harness/*.ts` to require those env values rather than embedding defaults in code.

### Acceptance Criteria

- **Task 15.1 (Env & `.env.example` Audit):** `.env` and `.env.example` contain all server, DB, Comm100, Chrome/Display, and Playwright harness config keys; `src/db/env.ts` provides fail-fast `requireEnvValue()` / `requireEnvInt()`.
  - *Pass*: Server/harness throw immediately with a clear missing-env error if a required key is unset.
- **Task 15.2 (Remove DB Fallbacks):** `postgres.ts`, `eventsDb.ts`, and `server.ts` fail fast if DB initialization fails and perform all runtime reads/writes and `chatId` idempotency against PostgreSQL without silent in-memory fallback.
  - *Pass*: Stopping/misconfiguring `DATABASE_URL` or `SHARED_DRIVE_*` causes immediate startup failure (non-zero exit).
- **Task 15.3 (Remove Hardcoded Code Defaults):** `server.ts`, `dashboardHtml.ts`, `scripts/clearDb.ts`, and `harness/*.ts` read URLs, hosts, ports, Chrome path, `DISPLAY`, timeouts, and harness defaults from `.env` instead of hardcoded constants.
  - *Pass*: `npm run typecheck`, `npm test`, and `npm audit` pass cleanly; live server starts and `/dashboard` + `/api/db-stats` reflect `.env` values.
