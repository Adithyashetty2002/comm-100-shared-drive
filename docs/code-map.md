# Code Map

Quick reference for locating files, exported symbols, and HTTP endpoints across the codebase.

---

## 1. Repository Layout

| Path | Role | Key Exports / Responsibilities |
| :--- | :--- | :--- |
| [`src/server.ts`](../src/server.ts) | Express Backend & Form Server | Routes for `/form/request`, `/api/catalog`, `/api/diagnose`, `/api/resolve`, `/api/cases`, `/api/comm100-webhook`, `/api/playwright/*`, `/dashboard`, `/metrics`, telemetry middleware, `COMM100_LOGS`, `TOOL_CALL_LOGS`. |
| [`src/dashboardHtml.ts`](../src/dashboardHtml.ts) | 3-Panel Console & Simulator UI | `renderOutlookDashboard()` — renders Helpdesk queues, search stream, 5 per-session tabs, ticket transitions, and embedded `Workspace -> Simulate Chats`. |
| [`src/data/samlUsers.ts`](../src/data/samlUsers.ts) | Mock SAML Directory | `MOCK_SAML_USERS`, `getSamlUserByEmail()`, `resolveSubmittedSessionIdentity()` (cancelled-form cookie isolation). |
| [`src/data/drivesAndAcls.ts`](../src/data/drivesAndAcls.ts) | Catalogs, ACLs & Guidance | `DEPARTMENT_CATALOGS`, `MOCK_ACLS`, `getDepartmentCatalog()`, `evaluateAccess()`, `buildDynamicResolutionGuidance()`, `isResolvedInChatChoice()`. |
| [`src/data/caseStore.ts`](../src/data/caseStore.ts) | Case Lifecycle & Fallback Store | `createCase()`, `getCase()`, `listCases()`, `deleteCase()`, `clearAllCasesInMemory()`, `isValidCaseStatus()`, `isValidCaseTransition()`, `updateCaseStatus()`. |
| [`src/db/env.ts`](../src/db/env.ts) | Env Config Reader | `readEnvValue()`, `requireEnvValue()`, `requireEnvInt()`, `requireEnvNumber()`, `requireEnvBool()` — fail-fast `.env` config reader. |
| [`src/db/postgres.ts`](../src/db/postgres.ts) | Primary PostgreSQL Layer | `initDb()`, `isDbReady()`, `requireDbReady()`, `getPool()`, `closeDb()`, `upsertChatSession()`, `insertToolCall()`, `listChatSessions()`, `listToolCalls()`, `createDbCase()`, `getDbCase()`, `getDbCaseByChatId()`, `listDbCases()`, `updateDbCaseStatus()`, `deleteDbSessionsByPrefix()`, `truncateAllDbTables()`, `getDbStats()`. |
| [`src/db/eventsDb.ts`](../src/db/eventsDb.ts) | Remote Analytics DB (`shared_drive_db`) | `initEventsDb()`, `isEventsDbReady()`, `insertEventRow()`, `logEvent()`, `closeEventsDb()`, `deleteEventRowsByChatPrefix()`, `truncateEventsTable()`. |
| [`src/db/backfill.ts`](../src/db/backfill.ts) | One-time Backfill Utility | Standalone script to repair/import legacy session data into PostgreSQL. |
| [`harness/cli.ts`](../harness/cli.ts) | Harness CLI Entrypoint | Parses CLI flags (`--comm100-preview`, `--sessions`, `--concurrency`, `--seed`, `--resume`, `--cleanup`, `--import`) and invokes driver + importer. |
| [`harness/runner.ts`](../harness/runner.ts) | Local Harness Runner | `runHarness()`, `createRunId()`, `resolveResumePlan()` — drives `/form/request` Postmate host, webhook endpoints, `/dashboard`, circuit breakers, and cleanup. |
| [`harness/comm100PreviewDriver.ts`](../harness/comm100PreviewDriver.ts) | Live Comm100 Preview Driver | `DEFAULT_COMM100_PREVIEW_URL`, `runComm100PreviewHarness()` — drives `dash15.comm100.io` widget, single-window reuse (`concurrency === 1`), `.webm` video recording, and `/dashboard` verification. |
| [`harness/pageHelpers.ts`](../harness/pageHelpers.ts) | Playwright DOM & Network Helpers | `createNetworkTracker()`, `captureMaskedScreenshot()`, `openEmbeddedCustomForm()`, `lookupEmailInForm()`, `selectDriveAndFillForm()`, `submitFormAndCapturePostmate()`, `openDashboardForChat()`, `inspectDashboardTabs()`, `transitionTicketInDashboard()`. |
| [`harness/scenarioGenerator.ts`](../harness/scenarioGenerator.ts) | Seeded Scenario Expander | `createSeededRng()` (`mulberry32`), `loadScenarioSuite()`, `generateScenarioPlan()`. |
| [`harness/scenarios/v1/scenarios.json`](../harness/scenarios/v1/scenarios.json) | Scenario Fixtures (`v1`) | `SCN-001` through `SCN-008` covering deflection, lifecycle, `O:` drive, custom path recovery, guest denial/`409`, Legal restriction, cancellation, and persona switching. |
| [`harness/schema.ts`](../harness/schema.ts) | Evidence Schema (`1.0.0`) | TypeScript definitions for `RunManifest`, `SessionRecord`, `StepEvidenceRecord`, `HarnessConfig`, `TimeoutAmbiguity`. |
| [`harness/redaction.ts`](../harness/redaction.ts) | Log Scrubbing & DOM Masking | `createRedactionContext()`, `redactString()`, `redactHeaders()`, `redactUnknown()`, `DOM_MASK_SCRIPT`, `DOM_UNMASK_SCRIPT`. |
| [`harness/importer.ts`](../harness/importer.ts) | Dry-Run Importer & Reporter | `importAndValidateRun()` — deduplicates `(attemptId, stepId)`, checks round-trip fidelity, writes `qualification-report.json` / `.md`. |
| [`harness/uiController.ts`](../harness/uiController.ts) | Embedded Dashboard Controller | `readPlaywrightUiConfig()`, `savePlaywrightUiConfig()`, `listSimulationRuns()`, `getPlaywrightUiState()`, `startPlaywrightRun()`, `stopPlaywrightRun()`, `resolveSafeRunFile()`, `importPlaywrightRun()`. |
| [`scripts/clearDb.ts`](../scripts/clearDb.ts) | Database Reset Script | Truncates local `comm100_shared_drive` tables, resets `it_case_seq` to `1001`, and truncates remote `events`. |
| [`scripts/generateErDocx.ts`](../scripts/generateErDocx.ts) | ER Word Doc Generator | Builds `docs/DATABASE_ER_DIAGRAM.docx` using `docx`. |
| [`tests/api.smoke.test.ts`](../tests/api.smoke.test.ts) | Backend Smoke Tests | Tests directory lookups, ACL verdicts, `409` transition guard, cancelled-form isolation, and `eventsDb` safety. |
| [`tests/harness.test.ts`](../tests/harness.test.ts) | Harness Integration Tests | Tests redaction, seeded planning, local browser runs, `--resume`, importer fidelity, and `/api/playwright/*` routes. |

---

## 2. HTTP Endpoints (`src/server.ts`)

| Method & Path | Telemetry (`tool_calls`) | Purpose |
| :--- | :--- | :--- |
| `GET /form/request` | Logged | Renders the embedded dynamic shared-drive request form + Postmate/Bot SDK bridge. |
| `ALL /api/catalog` | Logged | Resolves employee email/department to available drives, folders, and default operation. |
| `POST /api/diagnose` | Logged | Comm100 Webhook #1: evaluates ACLs and returns `CONFIRMED_ACCESS` / `CONFIRMED_DENIAL` / `INCONCLUSIVE` + steps. |
| `POST /api/resolve` | Logged | Comm100 Webhook #2: records `DEFLECTED` or creates one idempotent `DRV-xxxx` case. |
| `POST /api/cases` | Logged | Alias of `/api/resolve` for direct ticket escalation / creation. |
| `ALL /api/comm100-webhook` | Logged | Receives Comm100 Live Chat events (`ChatEnded`, transcripts, visitor metadata) and upserts `chat_sessions`. |
| `POST /api/form-submit-log` | Logged | Logs raw browser form fields submitted before Postmate hands off to Comm100. |
| `GET /api/cases/:caseId` | Logged (unless `X-Caller: dashboard-ui`) | Returns single `DRV-xxxx` case with `history`. |
| `PATCH /api/cases/:caseId` | Logged (unless `X-Caller: dashboard-ui`) | Advances ticket status (`OPEN -> IN_PROGRESS -> RESOLVED -> CLOSED`); `409` on invalid transition. |
| `GET /api/cases` | Skipped | Lists all IT cases (newest first). |
| `GET /api/webhook-logs` | Skipped | Lists recent `chat_sessions` with attached `toolCalls`. |
| `GET /api/tool-calls` | Skipped | Lists recent `tool_calls` with `httpMeta` and `dbTrace`. |
| `GET /api/db-stats` | Skipped | Reports PostgreSQL/EventsDB connection state, table counts, and `nextTicketNumber`. |
| `GET /api/health` | Logged | Service liveness JSON. |
| `GET /metrics` | Skipped | Prometheus exposition format (`http_requests_total`, `http_request_duration_seconds`, `cases_deflected_total`, `cases_created_total`). |
| `GET /dashboard`, `/admin`, `/admin/dashboard`, `/tasks` | Skipped | Serves the 3-panel Helpdesk Console + embedded `Simulate Chats` workspace. |
| `POST /api/client-log` | Skipped | Logs Postmate/client-side debug events to stdout. |
| `POST /api/test-cleanup` | Skipped | Deletes only synthetic rows matching `^harness-[a-zA-Z0-9_-]{1,64}$`. |
| `GET /api/playwright/state` | Skipped | Returns saved simulator config, scenarios, active run status/logs, and `artifacts/runs/` list. |
| `POST /api/playwright/config` | Skipped | Validates and saves `harness.config.local.json`. |
| `POST /api/playwright/runs/start` | Skipped | Spawns `tsx harness/cli.ts` in the background (`--import` enabled). |
| `POST /api/playwright/runs/stop` | Skipped | Sends `SIGTERM` (then `SIGKILL` after 2s) to active simulator child process. |
| `POST /api/playwright/runs/:runId/import` | Skipped | Runs `importAndValidateRun()` on `artifacts/runs/<runId>`. |
| `GET /api/playwright/runs/:runId/jsonl` | Skipped | Downloads `steps.jsonl` for `<runId>` (path-traversal guarded). |
| `GET /api/playwright/runs/:runId/videos/:filename` | Skipped | Streams `videos/*.webm` for `<runId>` (filename regex + path-traversal guarded). |
| `POST /api/playwright/clear-db` | Skipped | Truncates all operational + events tables, clears in-memory logs, and resets `it_case_seq` to `1001`. |

