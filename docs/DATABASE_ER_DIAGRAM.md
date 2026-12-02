# PostgreSQL Database ER Diagram & Schema Guide

**Database:** `comm100_shared_drive`  
**Owner:** `comm100_user`  
**Source of Truth:** [`src/db/postgres.ts`](../src/db/postgres.ts)

---

## 1. Entity-Relationship (ER) Diagram

### Mermaid ER Diagram
```mermaid
erDiagram
    chat_sessions {
        TEXT chat_id PK "Comm100 Chat ID (Primary Key)"
        TEXT id "Internal log ID (NOT NULL)"
        TEXT source "LIVE_CHAT_WEBHOOK etc."
        TEXT latest_event "ChatEnded, etc."
        TEXT visitor_id "Comm100 visitor UUID"
        TEXT visitor_email "SAML/Visitor email"
        TEXT visitor_name "Visitor display name"
        TEXT department "Department from SAML"
        TEXT job_title "Job title from SAML"
        TEXT manager_email "Manager email"
        JSONB security_groups "Array of AD groups"
        TEXT drive "Selected shared drive"
        TEXT folder "Selected folder path"
        TEXT operation "Read / Write / Full"
        TEXT symptom "Reported issue symptom"
        TEXT description "User issue description"
        TEXT diagnostic_result "CONFIRMED_ACCESS / CONFIRMED_DENIAL / etc."
        TEXT diag_explanation "Diagnostic explanation"
        TEXT ticket_id FK "Logical FK -> it_cases.id (nullable)"
        TEXT chat_transcript "Full chat transcript"
        JSONB client_info "IP, city, country"
        JSONB tasks "Remediate tasks JSON"
        JSONB raw_payload "Full webhook JSON"
        TIMESTAMPTZ created_at "Row created timestamp"
        TIMESTAMPTZ updated_at "Row updated timestamp"
    }

    tool_calls {
        TEXT id PK "Unique call ID (Primary Key)"
        TEXT chat_id FK "Logical FK -> chat_sessions.chat_id (indexed)"
        TEXT method "GET / POST / PATCH"
        TEXT path "API endpoint path"
        TEXT tool_name "Resolved bot tool name"
        INTEGER status_code "HTTP status code"
        INTEGER duration_ms "Execution time in ms"
        JSONB request_query "URL query parameters"
        JSONB request_body "JSON request payload"
        JSONB response_body "JSON response payload"
        JSONB http_meta "Ingress headers, IP, x-request-id"
        JSONB db_trace "Target DB operations per call"
        TIMESTAMPTZ called_at "Call timestamp (indexed DESC)"
    }

    it_cases {
        TEXT id PK "DRV-1001.. (via it_case_seq)"
        TEXT chat_id FK "Logical FK -> chat_sessions.chat_id (nullable)"
        TEXT requester_email "Requester email"
        TEXT drive "Shared drive name"
        TEXT folder "Folder path"
        TEXT symptom "Reported symptom"
        TEXT operation "Requested operation"
        TEXT description "User description"
        TEXT diagnostic_result "Diagnostic verdict"
        TEXT approval_status "Default: AUTO_APPROVED"
        TEXT status "Default: OPEN (OPEN/IN_PROGRESS/RESOLVED/CLOSED)"
        TEXT assigned_team "Default: IT Service Desk (Tier 1)"
        TIMESTAMPTZ created_at "Ticket created timestamp"
        TIMESTAMPTZ updated_at "Ticket updated timestamp"
    }

    it_case_history {
        SERIAL id PK "Auto-incrementing ID (Primary Key)"
        TEXT case_id FK "Enforced FK -> it_cases.id (ON DELETE CASCADE)"
        TEXT actor "Who made the change"
        TEXT action "Action description"
        TEXT note "Audit note"
        TIMESTAMPTZ created_at "Event timestamp"
    }

    chat_sessions ||--o{ tool_calls : "chat_id (1-to-many, logical)"
    chat_sessions |o--o| it_cases : "chat_id / ticket_id (1-to-0..1, logical)"
    it_cases ||--|{ it_case_history : "case_id (1-to-many, ENFORCED CASCADE)"
```

### Text / Box Diagram (Quick Reference)
```text
+-----------------------------------+          +-----------------------------------+
|          chat_sessions            |          |            it_cases               |
+-----------------------------------+          +-----------------------------------+
| PK  chat_id          (TEXT)       |<----+--->| PK  id               (TEXT)       |
|     id               (TEXT)       |     |    | FK* chat_id          (TEXT)       |
|     visitor_email    (TEXT)       |     |    |     requester_email  (TEXT)       |
|     visitor_name     (TEXT)       |     |    |     drive / folder   (TEXT)       |
|     department       (TEXT)       |     |    |     diagnostic_result(TEXT)       |
|     drive / folder   (TEXT)       |     |    |     approval_status  (TEXT)       |
|     diagnostic_result(TEXT)       |     |    |     status           (TEXT)       |
| FK* ticket_id        (TEXT) ------+-----+    |     assigned_team    (TEXT)       |
|     chat_transcript  (TEXT)       |     |    +-----------------+-----------------+
|     raw_payload      (JSONB)      |     |                      |
+-----------------+-----------------+     |                      | 1 (ENFORCED FK:
                  |                       |                      |    REFERENCES it_cases(id)
                  | 1 (Logical FK)        |                      |    ON DELETE CASCADE)
                  v *                     |                      v *
+-----------------------------------+     |    +-----------------------------------+
|            tool_calls             |     |    |         it_case_history           |
+-----------------------------------+     |    +-----------------------------------+
| PK  id               (TEXT)       |     |    | PK  id               (SERIAL)     |
| FK* chat_id          (TEXT) [IDX] |-----+    | FK  case_id          (TEXT) NOT NULL
|     method / path    (TEXT)       |          |     actor            (TEXT)       |
|     tool_name        (TEXT)       |          |     action           (TEXT)       |
|     status_code      (INTEGER)    |          |     note             (TEXT)       |
|     duration_ms      (INTEGER)    |          |     created_at       (TIMESTAMPTZ)|
|     request/response (JSONB)      |          +-----------------------------------+
+-----------------------------------+

Legend:
  PK   = Primary Key (unique, not null)
  FK   = Database-Enforced Foreign Key (REFERENCES ... ON DELETE CASCADE)
  FK*  = Logical / Application-Level Foreign Key (nullable, no strict constraint)
  IDX  = Database Index
```

---

## 2. How Every Table Is Related

| From (Child / Referencing) | To (Parent / Referenced) | Cardinality | Key Type | Why It Is Designed This Way |
| :--- | :--- | :--- | :--- | :--- |
| `it_case_history.case_id` | `it_cases.id` | **Many-to-One** (`N : 1`) | **Enforced FK** (`REFERENCES it_cases(id) ON DELETE CASCADE`) | Every audit log entry must belong to a real IT ticket. If a ticket is deleted, PostgreSQL automatically deletes its history rows. |
| `tool_calls.chat_id` | `chat_sessions.chat_id` | **Many-to-One** (`N : 0..1`) | **Logical FK*** (indexed via `idx_tool_calls_chat_id`) | A single Comm100 chat triggers multiple bot/API calls (`/api/catalog`, `/api/diagnose`, `/api/cases`, `/api/comm100-webhook`). Kept as a logical FK because `GET /api/catalog` or other calls can run before `ChatEnded` creates the `chat_sessions` row. |
| `it_cases.chat_id` | `chat_sessions.chat_id` | **Zero-or-One-to-One** (`0..1 : 0..1`) | **Logical FK*** (nullable) | Links an IT Service Desk ticket back to the Comm100 conversation that created it. Kept nullable because tickets can also be created directly via API or tests without a Comm100 `chat_id`, or `POST /api/cases` may arrive before `ChatEnded`. |
| `chat_sessions.ticket_id` | `it_cases.id` | **Zero-or-One-to-One** (`0..1 : 0..1`) | **Logical FK*** (nullable) | Allows direct lookup from a chat session to its `DRV-xxxx` ticket without a join. Kept nullable because a visitor may end or abandon a chat without submitting a ticket. |

### Why Some Foreign Keys Are Enforced and Others Are Logical (`FK*`)
- **Strict Enforcement (`it_case_history` -> `it_cases`):** When a ticket is created or updated, the `it_cases` row is always created first, so PostgreSQL can safely enforce referential integrity with `REFERENCES it_cases(id) ON DELETE CASCADE`.
- **Event-Order Flexibility (`chat_sessions`, `tool_calls`, `it_cases`):** In real-time Comm100 integrations, events do not always arrive in parent-before-child order:
  1. The bot calls `GET /api/catalog` and `POST /api/diagnose` and `POST /api/cases` **during** the live chat.
  2. Comm100 sends the `ChatEnded` webhook **after** the chat finishes (which creates/updates the `chat_sessions` row).
  3. If `tool_calls.chat_id` or `it_cases.chat_id` had a strict `REFERENCES chat_sessions(chat_id)` constraint, PostgreSQL would reject `tool_calls` and `it_cases` inserts whenever `ChatEnded` hasn't arrived yet. Using logical FKs avoids race-condition failures while preserving fast joins and lookups.

---

## 3. Detailed Table Schemas

### Table 1: `chat_sessions`
Stores one row per Comm100 conversation, including SAML visitor identity, extracted shared-drive issue details, the full chat transcript, and the raw webhook payload.

| Column | Data Type | Key / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `chat_id` | `TEXT` | **PK** | Unique Comm100 chat UUID (e.g., `80165162-d5ef-4219-b37f-8765af9d34d8`). |
| `id` | `TEXT` | `NOT NULL` | Internal log entry ID (e.g., `log_...`). |
| `source` | `TEXT` | `NOT NULL` | Event source (e.g., `LIVE_CHAT_WEBHOOK`). |
| `latest_event` | `TEXT` | `NOT NULL` | Latest Comm100 webhook event (e.g., `ChatEnded`). |
| `visitor_id` | `TEXT` | Nullable | Comm100 visitor UUID. |
| `visitor_email` | `TEXT` | Nullable | Visitor/requester email address. |
| `visitor_name` | `TEXT` | Nullable | Visitor display name (e.g., `David Kim`). |
| `department` | `TEXT` | Nullable | Department resolved from SAML directory. |
| `job_title` | `TEXT` | Nullable | Job title from SAML directory. |
| `manager_email` | `TEXT` | Nullable | Manager email from SAML directory. |
| `security_groups` | `JSONB` | `DEFAULT '[]'` | Security groups array (e.g., `["SG-Legal-Team", "SG-All-Employees"]`). |
| `drive` | `TEXT` | Nullable | Shared drive name. |
| `folder` | `TEXT` | Nullable | Target folder path. |
| `operation` | `TEXT` | Nullable | Requested operation (`Read`, `Write`, `Full`). |
| `symptom` | `TEXT` | Nullable | Symptom (`Folder Not Visible`, `Access Denied`, etc.). |
| `description` | `TEXT` | Nullable | Free-text description from the user. |
| `diagnostic_result` | `TEXT` | Nullable | Diagnostic outcome (`CONFIRMED_ACCESS`, `CONFIRMED_DENIAL`, etc.). |
| `diag_explanation` | `TEXT` | Nullable | Human-readable explanation of the diagnostic outcome. |
| `ticket_id` | `TEXT` | **FK*** (`-> it_cases.id`) | Linked `DRV-xxxx` ticket ID if a case was created. |
| `chat_transcript` | `TEXT` | Nullable | Complete conversation transcript (`⊙`-delimited segments). |
| `client_info` | `JSONB` | `DEFAULT '{}'` | Client metadata (`ip`, `city`, `country`). |
| `tasks` | `JSONB` | `DEFAULT '[]'` | Associated remediation task metadata. |
| `raw_payload` | `JSONB` | `DEFAULT '{}'` | Full raw JSON payload received from Comm100. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Timestamp when row was first created. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Timestamp when row was last updated (`ON CONFLICT DO UPDATE`). |

---

### Table 2: `tool_calls`
Stores every Comm100 AI bot / external API tool call (excluding internal Dashboard UI operator actions marked with `X-Caller: dashboard-ui`).

| Column | Data Type | Key / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | **PK** | Unique tool-call ID (e.g., `call_1795...`). |
| `chat_id` | `TEXT` | **FK*** (`-> chat_sessions.chat_id`), **IDX** | Comm100 `chat_id` when present in request payload. |
| `method` | `TEXT` | `NOT NULL` | HTTP method (`GET`, `POST`, `PATCH`). |
| `path` | `TEXT` | `NOT NULL` | Request path (e.g., `/api/diagnose`, `/api/cases`). |
| `tool_name` | `TEXT` | `NOT NULL` | Friendly tool name (e.g., `evaluate_access (/api/diagnose)`). |
| `status_code` | `INTEGER` | `NOT NULL` | HTTP response status code (e.g., `200`). |
| `duration_ms` | `INTEGER` | `NOT NULL` | Backend execution time in milliseconds. |
| `request_query` | `JSONB` | Nullable | URL query parameters (if any). |
| `request_body` | `JSONB` | Nullable | Request JSON body (if any). |
| `response_body` | `JSONB` | Nullable | Captured response JSON body. |
| `http_meta` | `JSONB` | `DEFAULT '{}'` | HTTP ingress metadata (`protocol`, `host`, `remoteIp`, `forwardedFor`, `xRequestId`, `userAgent`). |
| `db_trace` | `JSONB` | `DEFAULT '[]'` | Ordered list of database operations performed during the request. |
| `called_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()`, **IDX DESC** | Timestamp of the API call. |

**Indexes:**
- `idx_tool_calls_chat_id` on `tool_calls(chat_id)`
- `idx_tool_calls_called_at` on `tool_calls(called_at DESC)`

---

### Table 3: `it_cases`
Stores formal IT Service Desk tickets (`DRV-1001`, `DRV-1002`, ...) created from Comm100 or the API.

| Column | Data Type | Key / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | **PK** | Ticket ID generated from sequence `it_case_seq` (e.g., `DRV-1001`). |
| `chat_id` | `TEXT` | **FK*** (`-> chat_sessions.chat_id`) | Originating Comm100 `chat_id` (nullable). |
| `requester_email` | `TEXT` | `NOT NULL` | Requester email address. |
| `drive` | `TEXT` | `NOT NULL` | Shared drive name. |
| `folder` | `TEXT` | `NOT NULL` | Folder path. |
| `symptom` | `TEXT` | `NOT NULL` | Reported issue symptom. |
| `operation` | `TEXT` | `NOT NULL` | Requested permission/operation. |
| `description` | `TEXT` | `NOT NULL` | Issue description. |
| `diagnostic_result` | `TEXT` | `NOT NULL` | Diagnostic verdict at ticket creation. |
| `approval_status` | `TEXT` | `NOT NULL DEFAULT 'AUTO_APPROVED'` | Policy approval status. |
| `status` | `TEXT` | `NOT NULL DEFAULT 'OPEN'` | Current ticket status (`OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`). |
| `assigned_team` | `TEXT` | `NOT NULL DEFAULT 'IT Service Desk (Tier 1)'` | Assigned support team. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Ticket creation timestamp. |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Last status/field update timestamp. |

**Sequence:**
- `it_case_seq` (`START 1001`) generates sequential ticket numbers (`'DRV-' || nextval('it_case_seq')`).

---

### Table 4: `it_case_history`
Stores an immutable, chronological audit trail of every creation and status change for each ticket in `it_cases`.

| Column | Data Type | Key / Constraint | Description |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | **PK** | Auto-incrementing integer primary key. |
| `case_id` | `TEXT` | **FK** `NOT NULL REFERENCES it_cases(id) ON DELETE CASCADE` | Strictly references `it_cases.id`. |
| `actor` | `TEXT` | `NOT NULL` | Who performed the action (e.g., `System / Auto-Approval Engine`, `IT Service Desk (Dashboard UI)`). |
| `action` | `TEXT` | `NOT NULL` | Action summary (e.g., `Case Created`, `Status changed to CLOSED`). |
| `note` | `TEXT` | `NOT NULL` | Operator or system note. |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Timestamp of the audit event. |

---

## 4. End-to-End Example (How One Chat Connects All 4 Tables)

1. **User starts a Comm100 chat (`chat_id = 80165162-...`):**
   - Bot calls `GET /api/catalog?email=david.kim@example.test` -> logged in **`tool_calls`**.
   - Bot calls `POST /api/diagnose` -> logged in **`tool_calls`** (`chat_id = 80165162-...`).
2. **User clicks "Confirm & Submit":**
   - Bot calls `POST /api/cases` -> creates `DRV-1001` in **`it_cases`** (with `chat_id = 80165162-...`) and inserts `"Case Created"` into **`it_case_history`** (`case_id = 'DRV-1001'`), plus logs the API call in **`tool_calls`**.
3. **Chat ends (`ChatEnded` webhook):**
   - Comm100 calls `POST /api/comm100-webhook` -> upserts the session in **`chat_sessions`** (`chat_id = 80165162-...`, `ticket_id = 'DRV-1001'`, full `chat_transcript`) and logs the webhook call in **`tool_calls`**.
4. **IT Operator updates ticket in `/dashboard`:**
   - Dashboard sends `PATCH /api/cases/DRV-1001` with `X-Caller: dashboard-ui` -> updates `status` in **`it_cases`** and appends a new row to **`it_case_history`** (`actor = 'IT Service Desk (Dashboard UI)'`), without adding a row to `tool_calls`.

---

## 5. External Telemetry Table (`shared_drive_db.events`)

In addition to the 4 operational tables in `comm100_shared_drive`, [`src/db/eventsDb.ts`](../src/db/eventsDb.ts) writes non-blocking analytics events to `public.events` on the separate `shared_drive_db` PostgreSQL database (`id`, `timestamp`, `service`, `event_type`, `verdict`, `user_id`, `chat_id`, `request_id`, `latency_ms`, `metadata`). See [`docs/schema.md`](./schema.md) for full column and reset details.

