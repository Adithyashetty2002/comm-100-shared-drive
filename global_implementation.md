
## 2026-11-27 — Remote PostgreSQL `events` Telemetry (`shared_drive_db`)
- **Plan**: Add isolated `pg.Pool` (`src/db/eventsDb.ts`) connecting to `192.168.0.114:5432/shared_drive_db` using `.env` (`SHARED_DRIVE_HOST`, `SHARED_DRIVE_PORT`, `SHARED_DRIVE_DB`, `SHARED_DRIVE_USER`, `SHARED_DRIVE_PASSWORD`), extract shared `.env` reader (`src/db/env.ts`) for `postgres.ts` and `eventsDb.ts`, and log non-blocking `http_request`, `access_eval`, `case_deflected`, `case_created`, and `comm100_webhook` events from `src/server.ts` (excluding `GET /metrics` via `skipTelemetry` and an explicit `/metrics` guard) while leaving all existing endpoints and `DATABASE_URL` untouched.
- **Tasks Completed**: 7.1–7.5 (`task_list.md` Phase 7).
- **Verification**:
  - `npm run typecheck` (`tsc --noEmit`): passed.
  - `NODE_ENV=test npm test`: 11/11 tests passed (`tests/api.smoke.test.ts`).
  - Secret scan (`grep -rn "adithya123" src/ tests/ scripts/ .env.example`): no matches; `.env` and `.env.*` confirmed in `.gitignore`.
  - Live insert via `src/db/eventsDb.ts` (`initEventsDb()` + `insertEventRow()`): inserted row `id=1` into `shared_drive_db.events`.


## 2026-12-01 — Reusable Playwright Test Harness & Evaluation Capture Pipeline
- **Plan**: Implemented `playwright-core` (`1.65.1`) browser & evaluation capture harness (`harness/`) targeting `http://localhost:3000` (`/form/request` Postmate iframe host, Bot Webhook APIs `/api/diagnose`, `/api/resolve`, `/api/comm100-webhook`, and `/dashboard` 3-panel Helpdesk UI + ticket lifecycle), versioned scenario fixtures (`harness/scenarios/v1/scenarios.json`), seeded variation generator (`harness/scenarioGenerator.ts`), header/IP/email/DOM redaction (`harness/redaction.ts`), incremental JSONL runner with bounded workers/circuit breakers/timeout ambiguity detection/resume (`harness/runner.ts`, `harness/pageHelpers.ts`, `harness/cli.ts`), dry-run evaluation importer (`harness/importer.ts`), and prefix-restricted cleanup (`POST /api/test-cleanup` in `src/server.ts`, `deleteDbSessionsByPrefix` in `src/db/postgres.ts`, `deleteEventRowsByChatPrefix` in `src/db/eventsDb.ts`, `deleteCase` in `src/data/caseStore.ts`).
- **Tasks Completed**: Phases 8–12 (`task_list.md` 8.1–12.2).
- **Verification**:
  - `npm audit`: 0 vulnerabilities.
  - `npm run typecheck` (`tsc --noEmit`): passed.
  - `npm test` (`NODE_ENV=test node --import tsx --test tests/**/*.test.ts`): 18/18 passed (`tests/api.smoke.test.ts` + `tests/harness.test.ts`).
  - Stage 1 Smoke (`run_20261201102043_4201`): 1/1 sessions, 6/6 steps, `captureCompletenessRate: 1`, `roundTripFidelityPassed: true`.
  - Stage 3 Scale (`run_20261201102726_4201`): 100/100 sessions, 8/8 distinct scenarios, 552/552 steps, `captureCompletenessRate: 1`, `transportSuccessRate: 1`, `expectedBehaviorMatchRate: 1`, `verifiedDownstreamEffectRate: 1`, `roundTripFidelityPassed: true`, cleaned 100 sessions / 63 cases / 665 tool calls / 929 events.
  - Post-final-edit Stage 2 (`run_20261201103103_4201`): 20/20 sessions, 112/112 steps, `100%` completeness/transport/behavior/downstream/fidelity, DB baseline verified (`chat_sessions: 3, it_cases: 1, it_case_history: 1`).
  - Floorplan refreshed (`floorplan/index.html`).

## 2026-12-01 — Embedded Simulate Chats (Playwright) Workspace inside `/dashboard`
- **Plan**: Added `Workspace -> Simulate Chats` inside `src/dashboardHtml.ts` (no separate URL), with `Configure Chat Batch` (defaulting to `Parallel Browsers = 1`, `Slow-Mo = 150ms`, `Pace = 1000ms`), `Start/Stop Run`, `Clear DB`, `View Simulated Chats in Explorer`, live execution output, and `Simulation Runs` table (`Resume`, `Report`, `+ JSONL`, inline `.webm` video playback). Updated `harness/comm100PreviewDriver.ts` so `concurrency === 1` reuses one visible browser window sequentially without opening multiple windows. Added `/api/playwright/*` routes in `src/server.ts` (`skipTelemetry`) and `truncateAllDbTables()` / `truncateEventsTable()`.
- **Tasks Completed**: Phase 13 (`13.1`–`13.3`).
- **Verification**:
  - `npm run typecheck`: passed.
  - `npm test`: `19/19` passed (`tests/api.smoke.test.ts` + `tests/harness.test.ts` including `/dashboard` JS syntax check, `/api/playwright/state`, config persistence, and video path-traversal rejection).
  - Floorplan refreshed (`floorplan/index.html`).

---

## 2026-12-01 — Complete Engineering & Manager Documentation Suite

### Summary
Created and updated all project documentation required by `AGENTS.md` and stakeholder/manager reviews without modifying application source code or configuration.

### Files Created
- `README.md`
- `architecture.md`
- `design.md`
- `problems_and_solutions.md`
- `docs/code-map.md`
- `docs/schema.md`
- `docs/EXECUTIVE_BRIEF.md`
- `docs/RUNBOOK.md`

### Files Updated
- `HANDOFF.md`
- `docs/DATABASE_ER_DIAGRAM.md`
- `implementation.md`
- `task_list.md`

---

## 2026-12-01 — Phase 15: Zero-Fallback Strict Mode & `.env` Configuration

### Summary
Removed silent database/in-memory runtime fallbacks and moved all hardcoded runtime defaults/assumptions into `.env` and `.env.example` with fail-fast validation.

### Key Changes
- `src/db/env.ts`: Added `requireEnvValue()`, `requireEnvInt()`, `requireEnvNumber()`, `requireEnvBool()`.
- `src/db/postgres.ts`, `src/db/eventsDb.ts`, `scripts/clearDb.ts`, `src/server.ts`: Enforced fail-fast startup and PostgreSQL-only runtime reads/writes + `getDbCaseByChatId()` idempotency (`NODE_ENV !== "test"`); removed `inMemoryFallback` from `/api/db-stats`.
- `src/dashboardHtml.ts`, `harness/comm100PreviewDriver.ts`, `harness/uiController.ts`, `harness/cli.ts`: Replaced hardcoded URLs, ports, host labels, Chrome/Display paths, and harness defaults with `.env` values.
- `tests/api.smoke.test.ts`: Added strict env and `requireDbReady()` fail-fast test.

### Verification
- `npm audit`: `0` vulnerabilities.
- `npm run typecheck`: passed (`0` errors).
- `npm test`: `20/20` passing.
- 2026-12-02: Updated `.gitignore` to allow `.env.example` (`!.env.example`) and ignore `floorplan/`.
