# Demo & Operations Runbook

Practical guide for demonstrating the POC to stakeholders, verifying running services, running Playwright simulation batches, and resetting the database cleanly.

---

## 1. Environment & Service Health Checks

```bash
export PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH"

# Check backend health & DB status
curl -s http://localhost:3000/api/health
curl -s http://localhost:3000/api/db-stats

# Check running processes (server + Cloudflare tunnel)
ps aux | grep -E "tsx src/server\.ts|cloudflared" | grep -v grep
```

- **Backend & Dashboard:** `http://localhost:3000/dashboard`
- **Custom Form:** `http://localhost:3000/form/request`
- **Prometheus Metrics:** `http://localhost:3000/metrics`
- **Comm100 Preview Page:** `https://dash15.comm100.io/frontEnd/livechatpage/assets/livechat/previewpage/?campaignId=7ed88dec-2880-439c-bbee-a1b34269b09d&siteId=90009174&lang=en`
- **Headed Chrome Display:** `DISPLAY=:10.0`

---

## 2. Live Manager Demo Script (3 Minutes)

### Option A: Automated Video Demo via Dashboard Simulator (Recommended)
1. Open `http://localhost:3000/dashboard`.
2. In the left sidebar (**Workspace**), click **Simulate Chats**.
3. Keep defaults for a calm visual walkthrough:
   - `Chats to Run`: `1` (or `2`–`8`)
   - `Execution Mode`: `Live Comm100 Chatbot (Visible Browser)`
   - `Parallel Browsers`: `1 (One after another)`
   - `Step Slow-Mo (ms)`: `150`
   - `Record Video (.webm)`: checked
4. Click **Start Simulated Chat(s)**. A single Chrome window opens on `DISPLAY=:10.0` and walks through the Comm100 chat, form lookup, submission, diagnosis, quick-reply choice, and dashboard check.
5. Click **View Simulated Chats in Explorer** to inspect the session across all 5 right-panel tabs (`Overview`, `Web / HTTPS`, `Tool Calls`, `Metadata`, `Transcript`), or click **Video** / **Report** in the **Simulation Runs** table.

### Option B: Interactive Comm100 Live Chat Demo
1. Open the Comm100 Preview URL and type `"Shared drive access"`.
2. Open the embedded form card and enter a sample persona:
   - **Self-Service Deflection (`CONFIRMED_ACCESS`):** `alex.turner@example.test` → `Finance Share (M365)` → `/Reports` → `Read` → submit → click **Issue Resolved (No Ticket Needed)** → verify `DEFLECTED` in `/dashboard` (no `DRV-xxxx` ticket created).
   - **Ticket Escalation (`CONFIRMED_DENIAL`):** `jordan.lee@example.test` → `Finance Share (M365)` → `/Invoices` → `Write` → submit → click **Not Resolved - Raise Ticket** → note `DRV-1001+` → advance `OPEN → IN_PROGRESS → RESOLVED → CLOSED` in `/dashboard` and observe terminal `CLOSED` lock.
   - **Platform Caveat (`INCONCLUSIVE`):** `taylor.swift@example.test` → `O: Drive (Network File Share)` → `Custom Path...` → `O:/Policies` → note the `#oDriveAlert` warning banner and `INCONCLUSIVE` verdict.

---

## 3. Resetting State Between Demos

- **Via UI:** Click **Clear DB** in **Workspace → Simulate Chats** (`POST /api/playwright/clear-db`).
- **Via CLI:**
  ```bash
  export PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH"
  npx tsx scripts/clearDb.ts
  ```
  Both reset `chat_sessions`, `tool_calls`, `it_cases`, `it_case_history`, `events`, and restart `it_case_seq` at `1001`.
- **Synthetic `harness-*` Only Cleanup:** Run with `--cleanup` (local harness mode) or call `POST /api/test-cleanup` with `{"prefix":"harness-..."}`.

---

## 4. CLI Verification & Batch Commands

```bash
export PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH"

# 1. Dependency, type & automated test gates
npm audit
npm run typecheck
npm test

# 2. Local harness qualification batch (20 chats, 4 workers, auto-cleanup + report)
npm run harness:run -- --sessions 20 --concurrency 4 --seed 4201 --no-screenshots --cleanup --import

# 3. Live Comm100 preview run with video recording
DISPLAY=:10.0 npm run harness:comm100 -- --sessions 1 --concurrency 1 --slow-mo 150 --record-video --import

# 4. Re-run qualification importer on an existing run folder
npm run harness:import -- --run-id <runId>
```

---

## 5. Interactive Architecture Map (Floorplan)

- Refresh after code edits:
  ```bash
  PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH" node ~/.gemini/config/plugins/floorplan/skills/floorplan/scripts/refresh.mjs .
  ```
- Open/start map server (`floorplan/` stays gitignored):
  ```bash
  PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH" node ~/.gemini/config/plugins/floorplan/skills/floorplan/scripts/open.mjs .
  ```
- Stop map server: `node floorplan/serve.mjs --stop`

---

## 6. Common Troubleshooting

| Symptom | Cause | Fix |
| :--- | :--- | :--- |
| Comm100 webhooks fail or time out | Cloudflare Quick Tunnel stopped or URL changed | Restart `cloudflared tunnel --url http://127.0.0.1:3000` and update Comm100 webhook URLs with the new `https://...trycloudflare.com` host. |
| Webhook #1 (`POST /api/diagnose`) silently skipped for `O:` drive | Unescaped `\` in `{!Variable.folder}` (`O:\Policies` or `\\fileserver\...`) breaks Comm100 JSON payload template | Use forward-slash `O:/Policies` in live Comm100 tests or escape backslashes in the Comm100 webhook body template. |
| `node` or `npm` command not found | Non-default Node path on this machine | Prepend `export PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH"`. |
| Visible Chrome fails to launch in Comm100 mode | Missing `DISPLAY` env var | Set `DISPLAY=:10.0` (or switch to `Live Comm100 Chatbot (Headless)`). |

