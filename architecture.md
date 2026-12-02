# System Architecture

## 1. High-Level Topology

The system connects an employee-facing **Comm100 Live Chat** widget (with an embedded dynamic custom form) to a **Node.js / TypeScript Express** backend via a **Cloudflare Quick Tunnel**, backed by two **PostgreSQL** databases, a **3-panel Helpdesk Console**, and an embedded **Playwright Simulation & Qualification Harness**.

```mermaid
flowchart TD
    subgraph Employee["Employee Interaction Layer"]
        U["Corporate Employee"] -->|"Starts chat / opens form"| C100["Comm100 Live Chat Widget"]
        C100 -->|"Iframe GET /form/request"| Form["Embedded Dynamic Form"]
        Form -->|"GET /api/catalog?email=..."| Svr
        Form -->|"Postmate bot.variable + bot.sendForm.submit"| C100
    end

    subgraph Ingress["Public HTTPS Ingress"]
        C100 -->|"HTTPS Webhooks"| CF["Cloudflare Quick Tunnel (.trycloudflare.com)"]
        CF -->|"http://127.0.0.1:3000"| Svr["Express Server (src/server.ts)"]
    end

    subgraph Core["Backend Domain & Persistence"]
        Svr --> Identity["SAML & Identity Guard (src/data/samlUsers.ts)"]
        Svr --> ACL["Catalog, ACL & Guidance Engine (src/data/drivesAndAcls.ts)"]
        Svr --> Cases["Case State Machine (src/data/caseStore.ts)"]
        Svr --> PG[("PostgreSQL: comm100_shared_drive")]
        Svr -->|"fire-and-forget logEvent()"| EventsDB[("Remote PostgreSQL: shared_drive_db.events")]
        Svr --> Prom["Prometheus Metrics (/metrics)"]
    end

    subgraph Helpdesk["IT Service Desk & Simulator (/dashboard)"]
        Dash["3-Panel Support Console (src/dashboardHtml.ts)"] -->|"GET/PATCH /api/* (X-Caller: dashboard-ui)"| Svr
        Dash -->|"Workspace -> Simulate Chats (/api/playwright/*)"| UICtrl["UI Controller (harness/uiController.ts)"]
        UICtrl -->|"Spawns tsx harness/cli.ts"| Harness["Playwright Harness (runner.ts / comm100PreviewDriver.ts)"]
        Harness -->|"Drives Chrome (DISPLAY=:10.0)"| C100
        Harness -->|"Local mode: /form/request, /api/*, /dashboard"| Svr
        Harness -->|"JSONL + .webm + Qualification Report"| Artifacts[("artifacts/runs/<runId>")]
    end
```

---

## 2. End-to-End Chat & Webhook Sequence

```mermaid
sequenceDiagram
    autonumber
    participant Emp as Employee (Browser)
    participant C100 as Comm100 Bot & Widget
    participant Form as /form/request (Iframe)
    participant Svr as Express Backend (:3000)
    participant DB as PostgreSQL (comm100_shared_drive)
    participant Ops as IT Operator (/dashboard)

    Emp->>C100: Types "Shared drive access"
    C100->>Form: Opens embedded custom form
    Emp->>Form: Enters corporate email
    Form->>Svr: GET /api/catalog?email=...
    Svr-->>Form: Department drives & folders (MOCK_SAML_USERS + DEPARTMENT_CATALOGS)
    Emp->>Form: Selects Drive, Folder, Operation, Symptom, Description & Submits
    Form->>Svr: POST /api/form-submit-log (telemetry)
    Form->>C100: Postmate setValue(bot.variable) + bot.sendForm.submit + bot.sendForm.close
    C100->>Svr: POST /api/diagnose (Webhook #1)
    Svr->>DB: UPSERT chat_sessions + INSERT tool_calls (+ remote events)
    Svr-->>C100: Verdict (CONFIRMED_ACCESS / CONFIRMED_DENIAL / INCONCLUSIVE) + chat_message + options
    C100-->>Emp: Displays finding, remediation steps, and 2 option buttons

    alt Employee clicks "Issue Resolved (No Ticket Needed)"
        Emp->>C100: Clicks primary option
        C100->>Svr: POST /api/resolve (Webhook #2)
        Svr->>DB: UPSERT chat_sessions (ticket_id = DEFLECTED)
        Svr-->>C100: "Glad that resolved your issue! No IT ticket was created."
    else Employee clicks "Not Resolved - Raise Ticket"
        Emp->>C100: Clicks secondary option
        C100->>Svr: POST /api/resolve or /api/cases (Webhook #2)
        Svr->>DB: INSERT it_cases (DRV-1001..) + it_case_history + UPSERT chat_sessions
        Svr-->>C100: "Ticket DRV-XXXX has been raised..."
    end

    C100->>Svr: POST /api/comm100-webhook (ChatEnded + transcript)
    Svr->>DB: UPSERT chat_sessions (full transcript + raw_payload)
    Ops->>Svr: GET /api/webhook-logs, /api/cases, PATCH /api/cases/:caseId (X-Caller: dashboard-ui)
    Svr->>DB: UPDATE it_cases + INSERT it_case_history (excluded from tool_calls)
```

---

## 3. Architectural Boundaries & Non-Negotiable Decisions

1. **Zero Python:** All server, database, script, test, and Playwright code runs on Node.js + TypeScript.
2. **Telemetry Isolation:** Internal operator actions (`X-Caller: dashboard-ui`), dashboard polling (`/api/webhook-logs`, `/api/tool-calls`, `/api/db-stats`, `GET /api/cases`), `/metrics`, `/api/test-cleanup`, and `/api/playwright/*` are excluded from `tool_calls` via `skipTelemetry` in [server.ts](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/server.ts#L422-L441).
3. **Strict Fail-Fast Dual-DB Persistence (Zero Runtime Fallbacks):**
   - Runtime (`NODE_ENV !== "test"`) requires all `.env` variables (`PORT`, `BACKEND_TARGET_URL`, `DATABASE_URL`, `SHARED_DRIVE_*`, `COMM100_PREVIEW_URL`, `CHROME_EXECUTABLE_PATH`, `DISPLAY`, `HARNESS_*`) and fails fast on startup if any env key is missing or either PostgreSQL (`comm100_shared_drive`) or remote analytics (`shared_drive_db.events`) is unreachable.
   - All runtime API reads, writes, and `chatId` ticket idempotency run strictly against PostgreSQL (`requireDbReady()`); `NODE_ENV=test` remains isolated for unit/integration tests.
4. **In-App Simulation Workspace:** Playwright batch execution lives inside `/dashboard` (`Workspace -> Simulate Chats`) via `harness/uiController.ts`, spawning `tsx harness/cli.ts` as a child process and reading `artifacts/runs/` safely (path-traversal guarded).
5. **Safe Synthetic Cleanup:** `POST /api/test-cleanup` strictly requires a `harness-[a-zA-Z0-9_-]{1,64}` prefix and only deletes synthetic rows matching that `chat_id` prefix.

