# Comm100 Shared-Drive & Folder Access POC

Proof of Concept (POC) demonstrating automated **Shared-Drive & Folder Access** troubleshooting, self-service ticket deflection, and IT Service Desk ticket escalation using **Comm100 Live Chat** + a **Node.js / TypeScript** backend + **PostgreSQL** + an embedded **Playwright** simulation and qualification workspace.

---

## Documentation Index

### For Managers & Stakeholders
- **[Executive Brief](docs/EXECUTIVE_BRIEF.md)** — Business objective, what the POC proves, live vs. mocked scope, verified test results, security gaps, and path to production.
- **[Demo & Operations Runbook](docs/RUNBOOK.md)** — Step-by-step live demo walkthrough (Comm100 chat + Dashboard Playwright simulator), service startup, DB reset, and troubleshooting.
- **[Project Handoff](HANDOFF.md)** — Current environment URLs, Comm100 IDs, PostgreSQL databases, and verified baseline.

### For Engineering & Architecture
- **[System Architecture](architecture.md)** — Component topology, webhook/Postmate request flows, database boundaries, and stack constraints.
- **[Technical Design](design.md)** — Identity & cookie isolation, ACL evaluation rules, ticket state machine, Postmate form bridge, and Playwright harness design.
- **[Code Map](docs/code-map.md)** — File-by-file module guide and full HTTP endpoint inventory.
- **[Database Schema](docs/schema.md)** — Exact PostgreSQL tables, columns, keys, indexes, and sequence rules (`comm100_shared_drive` and `shared_drive_db.events`).
- **[Database ER Diagram](docs/DATABASE_ER_DIAGRAM.md)** — Visual Mermaid and ASCII ER diagrams ([Word version](docs/DATABASE_ER_DIAGRAM.docx)).
- **[Problems & Solutions](problems_and_solutions.md)** — Root causes and fixes for integration issues encountered in Comm100, Postmate, PostgreSQL, and Playwright.
- **[Implementation Plan](implementation.md)** & **[Task List](task_list.md)** — Phased build history and acceptance criteria.

---

## Stack & Constraints
- **Runtime / API:** Node.js + TypeScript (`tsx`) + Express (`src/server.ts`)
- **UI Surfaces:**
  - Employee-facing: Comm100 Live Chat Widget + Dynamic Custom Form (`GET /form/request`)
  - Helpdesk & Simulation: Embedded 3-panel IT Service Desk Console & Playwright Workspace (`GET /dashboard`)
- **Persistence & Observability:** PostgreSQL (`pg`: `comm100_shared_drive` + `shared_drive_db.events`) + Prometheus (`GET /metrics`)
- **Browser Automation:** `playwright-core` (`1.65.1`) using `/opt/google/chrome/google-chrome` and Playwright ffmpeg v1013
- **Strict Rules:** Zero Python; no `git commit` or `git push` by automated agents; follow `AGENTS.md` approval gates.

---

## Quick Start & Commands

```bash
# Ensure Node/npm is on PATH
export PATH="/usr/lib/chatgpt/resources/cua_node/bin:$PATH"

# Quality gates
npm audit
npm run typecheck
npm test

# Start backend server (port 3000)
npm start

# Reset PostgreSQL tables + it_case_seq (1001)
npx tsx scripts/clearDb.ts

# Run Playwright harnesses via CLI
npm run harness:smoke
npm run harness:run -- --sessions 20 --concurrency 4 --seed 4201 --no-screenshots --cleanup --import
npm run harness:comm100 -- --sessions 1 --concurrency 1 --slow-mo 150 --record-video --import
```

## Key Local & Live URLs
- **Helpdesk Dashboard & Simulate Chats:** `http://localhost:3000/dashboard` (aliases: `/admin`, `/admin/dashboard`, `/tasks`)
- **Embedded Custom Form:** `http://localhost:3000/form/request`
- **Health & Metrics:** `http://localhost:3000/api/health` | `http://localhost:3000/metrics`
- **Comm100 Preview Page:** `https://dash15.comm100.io/frontEnd/livechatpage/assets/livechat/previewpage/?campaignId=7ed88dec-2880-439c-bbee-a1b34269b09d&siteId=90009174&lang=en`

