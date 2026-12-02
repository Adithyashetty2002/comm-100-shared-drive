# Comm100 Shared Drive POC — Project Handoff & Context

**Project Directory:** `/home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc`  
**Last Updated:** 2026-12-01

---

## 1. Strict Constraints & Preferences
- **Zero Python:** All scripts, backend, harness, and tooling must remain in **Node.js / TypeScript**.
- **Git Rules:** Never run `git commit` or `git push` (user commits exclusively). Keep `floorplan/`, `artifacts/`, `harness.config.local.json`, and `.env` untracked via `.gitignore`.
- **Approval Gates (`AGENTS.md`):** Read-only investigation until explicitly approved; update `implementation.md`, `task_list.md`, `global_implementation.md`, and refresh Floorplan (`refresh.mjs .`) after code edits.
- **Node/npm binary path on this machine:** `export PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH"`.

---

## 2. Running Services & URLs (Verify with `ps` if restarted)
- **Backend Server (`tsx src/server.ts`):** `http://localhost:3000`
  - **3-Panel Helpdesk Dashboard & Embedded Simulator:** `http://localhost:3000/dashboard` (`Workspace -> Simulate Chats`; aliases `/admin`, `/admin/dashboard`, `/tasks`)
  - **Embedded Custom Form:** `http://localhost:3000/form/request`
  - **Prometheus Metrics & Health:** `http://localhost:3000/metrics` | `http://localhost:3000/api/health`
- **Cloudflare Quick Tunnel:** `https://robbie-built-brochure-wave.trycloudflare.com` → `http://127.0.0.1:3000`
- **Comm100 Live Chat Preview:**
  - **URL:** `https://dash15.comm100.io/frontEnd/livechatpage/assets/livechat/previewpage/?campaignId=7ed88dec-2880-439c-bbee-a1b34269b09d&siteId=90009174&lang=en`
  - **Site ID:** `90009174` | **Bot ID:** `796c9afc-6171-4def-a665-11e9c6d7e90c` | **Intent ID:** `d4819915-156e-4ef8-83e9-ba43c49f6f6c`
- **Display for Headed Chrome:** `DISPLAY=:10.0` (Playwright `1.65.1`, `/opt/google/chrome/google-chrome`, ffmpeg v1013 at `~/.cache/ms-playwright/ffmpeg-1013`).

---

## 3. PostgreSQL Databases & Reset Utilities
1. **Primary Operational DB (`DATABASE_URL` → `comm100_shared_drive`):**
   - `chat_sessions` (`PK chat_id`), `tool_calls` (with `http_meta`, `db_trace`), `it_cases` (`DRV-1001+` via `it_case_seq`), `it_case_history` (`ON DELETE CASCADE`).
2. **Remote Analytics DB (`SHARED_DRIVE_*` → `192.168.0.114:5432/shared_drive_db`):**
   - `public.events` (`src/db/eventsDb.ts`, `2000ms` timeouts, fire-and-forget `logEvent()`, disabled when `NODE_ENV=test`).
3. **Reset & Cleanup:**
   - **Full reset:** `npx tsx scripts/clearDb.ts` or Dashboard **Clear DB** (`POST /api/playwright/clear-db`) truncates all tables and resets `it_case_seq` to `1001`.
   - **Synthetic `harness-*` cleanup:** `POST /api/test-cleanup` (`deleteDbSessionsByPrefix`, `deleteEventRowsByChatPrefix`).

---

## 4. Implemented Components & Verified Baseline
- **Backend & Domain (`src/`):** `src/server.ts`, `src/dashboardHtml.ts`, `src/data/samlUsers.ts`, `src/data/drivesAndAcls.ts`, `src/data/caseStore.ts`, `src/db/{env,postgres,eventsDb,backfill}.ts`.
- **Playwright Harness (`harness/`):** `cli.ts`, `runner.ts`, `comm100PreviewDriver.ts` (single-window reuse at `concurrency === 1`), `pageHelpers.ts`, `scenarioGenerator.ts` (`SCN-001`–`SCN-008`), `schema.ts` (`v1.0.0`), `redaction.ts`, `importer.ts`, `uiController.ts`.
- **Checks Passing:** `npm audit` (`0` vulnerabilities), `npm run typecheck` (`tsc --noEmit`), `npm test` (`20/20` passing in `tests/api.smoke.test.ts` + `tests/harness.test.ts`), and strict `.env` / PostgreSQL fail-fast mode active (`NODE_ENV !== "test"`).
- **Documentation Suite:** See `README.md`, `docs/EXECUTIVE_BRIEF.md`, `architecture.md`, `design.md`, `docs/code-map.md`, `docs/schema.md`, `docs/DATABASE_ER_DIAGRAM.md`, `docs/RUNBOOK.md`, and `problems_and_solutions.md`.
