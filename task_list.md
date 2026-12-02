# Task List: Comm100 Shared-Drive & Folder Access POC

## Phase 1: Project Scaffolding & Mock Models (Milestone 1)
- [x] 1.1 Initialize Node.js project with TypeScript and Express in `/home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc`.
- [x] 1.2 Implement mock SAML Identity Store (`data/samlUsers.ts`) with synthetic test users, departments, and security groups.
- [x] 1.3 Implement mock Samba/SMB & Cloud Drive Store (`data/drivesAndAcls.ts`) with permissions matrices for Finance Share, HR Documents, and O: Drive.
- [x] 1.4 Implement in-memory Case Datastore (`data/caseStore.ts`) with status transitions and audit history.
- [x] 1.5 Implement Comm100 webhook endpoints (`/api/diagnose` and `/api/cases`).
- [x] 1.6 Verify local execution with smoke test (`tests/api.smoke.test.ts`) and execute quality gates (Type check, Lint, Smoke test).

## Phase 2: Secure Public Ingress & Live Comm100 Connection (Milestone 1 Verification)
- [x] 2.1 Start local backend server on port 3000.
- [x] 2.2 Spin up Cloudflare Tunnel (`cloudflared`) to expose `http://localhost:3000` via public HTTPS URL.
- [x] 2.3 Provide Comm100 Webhook card URLs.
- [x] 2.4 Connect Comm100 Action Flow webhooks (`/api/diagnose`, `/api/resolve`, `/api/cases`, `/api/comm100-webhook`).
- [x] 2.5 Verify live end-to-end messages in Comm100 chat window.

## Phase 3: Dynamic In-Chat Form Generation (Milestone 2)
- [x] 3.1 Implement embedded dynamic custom form endpoint (`GET /form/request`) with Postmate & Comm100 Bot SDK handshake.
- [x] 3.2 Wire drive selection and folder fields populated dynamically from `GET /api/catalog` (`src/data/drivesAndAcls.ts`).
- [x] 3.3 Verify form renders directly inside the Comm100 live chat widget.

## Phase 4: Form Submission, ACL Diagnostics & Review (Milestone 3)
- [x] 4.1 Implement `POST /api/diagnose` reading Comm100 bot variables (`Drive`, `Folder`, `Operation`, `Symptom`, `Description`, `Email`).
- [x] 4.2 Implement simulated diagnostic engine checking SAML group membership against `MOCK_ACLS` (`CONFIRMED_ACCESS`, `CONFIRMED_DENIAL`, `INCONCLUSIVE`).
- [x] 4.3 Return dynamic self-service guidance (`chat_message`) with `Issue Resolved (No Ticket Needed)` and `Not Resolved - Raise Ticket` quick-reply options.
- [x] 4.4 Verify form submission and diagnostic summary in Comm100 chat.

## Phase 5: Deflection, Ticket Creation & Helpdesk Dashboard Sync (Milestones 4 & 5)
- [x] 5.1 Implement self-service deflection vs. ticket escalation (`POST /api/resolve` and `POST /api/cases`) with `AUTO_APPROVED` policy defaults.
- [x] 5.2 Implement idempotent ticket creation (`DRV-1001+` via `it_case_seq`) preventing duplicate tickets per `chatId`.
- [x] 5.3 Return deflection or ticket confirmation `chat_message` to Comm100 chat.
- [x] 5.4 Implement 3-panel Helpdesk Dashboard (`GET /dashboard` in `src/dashboardHtml.ts`) replacing external UI prototypes.
- [x] 5.5 Implement Helpdesk REST endpoints (`GET /api/cases`, `GET /api/cases/:caseId`, `PATCH /api/cases/:caseId`) with `X-Caller: dashboard-ui` telemetry isolation.
- [x] 5.6 Verify strict ticket lifecycle (`OPEN -> IN_PROGRESS -> RESOLVED -> CLOSED`) and terminal `CLOSED` `409` guard.

## Phase 6: Edge Cases, Security & Documentation (Milestone 6)
- [x] 6.1 Test `O:` drive unconfirmed platform warning (`#oDriveAlert`) and `INCONCLUSIVE` manual path handling (`O:/Policies`).
- [x] 6.2 Test cancelled-form visitor cookie isolation (`resolveSubmittedSessionIdentity`).
- [x] 6.3 Test duplicate submission idempotency and guest fallback denial.
- [x] 6.4 Create/update full engineering & manager documentation suite (`README.md`, `architecture.md`, `design.md`, `problems_and_solutions.md`, `docs/*`, `HANDOFF.md`).

## Phase 7: Remote PostgreSQL `events` Telemetry (`shared_drive_db`)
- [x] 7.1 Add `SHARED_DRIVE_*` credentials to `.env` and placeholders to `.env.example`.
- [x] 7.2 Extract shared `.env` lookup helper (`src/db/env.ts`) and reuse in `src/db/postgres.ts`.
- [x] 7.3 Implement isolated `src/db/eventsDb.ts` pool and non-blocking `logEvent()` / `insertEventRow()` targeting `public.events`.
- [x] 7.4 Hook `initEventsDb()` and fire-and-forget `logEvent()` calls into `src/server.ts` without modifying existing endpoint behavior.
- [x] 7.5 Add smoke tests in `tests/api.smoke.test.ts`, run quality gates (`tsc --noEmit`, `npm test`), and verify one test row inserts into `shared_drive_db.events`.

## Phase 8: Playwright Harness Scaffolding, Schema & Cleanup Support
- [x] 8.1 Add `playwright-core` to `package.json` `devDependencies` (after approval) and create `harness.config.example.json`.
- [x] 8.2 Implement safe prefix-restricted `POST /api/test-cleanup` in `src/server.ts` and `src/db/postgres.ts` (`harness-*` prefix only).
- [x] 8.3 Define versioned evidence types/schema (`harness/schema.ts`), redaction & DOM masking helpers (`harness/redaction.ts`), and example JSON records (complete, failed, partial/timed-out).

## Phase 9: Browser Drivers & Single-Step Real Capture
- [x] 9.1 Implement Playwright runner (`harness/runner.ts`) with isolated `browser.newContext()`, Postmate iframe host for `/form/request`, Bot Webhook step driver, and `/dashboard` POM/locators.
- [x] 9.2 Run 1-session authorized smoke scenario against `http://localhost:3000` and verify exact captured DOM, HTTP/tool-call, and DB receipt evidence.

## Phase 10: Versioned Scenarios, Seeded Variation & Scale Controls
- [x] 10.1 Author versioned scenario fixtures (`harness/scenarios/v1/scenarios.json`) covering all required edge cases and multi-step flows.
- [x] 10.2 Implement seeded variation generator (`harness/scenarioGenerator.ts`), bounded worker pool, incremental JSONL writers, circuit breakers, timeout ambiguity checks, and `--resume` support.

## Phase 11: Dry-Run Importer, Reporting & Automated Tests
- [x] 11.1 Implement dry-run evaluation importer & qualification reporter (`harness/importer.ts`) with round-trip fidelity checks and deduplication.
- [x] 11.2 Add automated tests (`tests/harness.test.ts`) covering context isolation, step ordering, observed vs inferred correlation, deduplication, and timeout ambiguity recovery.

## Phase 12: Staged Qualification Runs & Quality Gates
- [x] 12.1 Run staged qualification against live `http://localhost:3000` (1 -> 20 -> 100 sessions; explicit `--confirm-scale` gate enforced above 100 live sessions) with cleanup verification.
- [x] 12.2 Run full quality gates (`npm audit`, `npm run typecheck`, `npm test`), refresh Floorplan via `refresh.mjs`, and append audit summary to `global_implementation.md`.

## Phase 13: Embedded Simulate Chats (Playwright) Workspace in `/dashboard`
- [x] 13.1 Add `Workspace -> Simulate Chats` nav item and embedded `Configure Chat Batch` + `Simulation Runs` panel inside `src/dashboardHtml.ts` (no separate URL).
- [x] 13.2 Update `harness/comm100PreviewDriver.ts` so `concurrency = 1` runs sequentially inside one calm browser window (clearing cookies/storage per chat) with `slowMo = 150ms` default.
- [x] 13.3 Add `/api/playwright/*` routes in `src/server.ts` (excluded from `tool_calls` telemetry) + `.gitignore` `harness.config.local.json`, add tests in `tests/harness.test.ts`, run gates, and refresh Floorplan.

## Phase 14: Complete Engineering & Manager Documentation Suite
- [x] 14.1 Create `README.md`, `architecture.md`, `design.md`, `problems_and_solutions.md`, `docs/code-map.md`, `docs/schema.md`, `docs/EXECUTIVE_BRIEF.md`, and `docs/RUNBOOK.md`.
- [x] 14.2 Update `HANDOFF.md`, `docs/DATABASE_ER_DIAGRAM.md`, `implementation.md`, `task_list.md`, and append to `global_implementation.md`.



## Phase 15: Zero-Fallback Strict Mode & Environment-Driven Config
- [x] 15.1 Add strict `requireEnvValue()` / `requireEnvInt()` helpers in `src/db/env.ts` and move all runtime assumptions (`PORT`, `BACKEND_TARGET_URL`, `EVENTS_SERVICE_NAME`, `COMM100_PREVIEW_URL`, `CHROME_EXECUTABLE_PATH`, `DISPLAY`, `HARNESS_*`) into `.env` and `.env.example`.
- [x] 15.2 Remove silent PostgreSQL / EventsDB fallbacks in `src/db/postgres.ts`, `src/db/eventsDb.ts`, and `src/server.ts` (fail-fast startup, DB-only reads/writes, DB-backed `chatId` idempotency, remove `inMemoryFallback`).
- [x] 15.3 Update `src/dashboardHtml.ts`, `scripts/clearDb.ts`, and `harness/*.ts` to require `.env` configuration with zero hardcoded defaults, then update `tests/` and run all quality gates (`npm audit`, `npm run typecheck`, `npm test`, live check) + `refresh.mjs`.
