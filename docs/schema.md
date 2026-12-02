# Database Schema Reference

Verified directly against [`src/db/postgres.ts`](../src/db/postgres.ts) and [`src/db/eventsDb.ts`](../src/db/eventsDb.ts).

---

## 1. Primary Operational Database (`DATABASE_URL` → `comm100_shared_drive`)

### Sequence: `it_case_seq`
```sql
CREATE SEQUENCE IF NOT EXISTS it_case_seq START 1001;
```
Used by `createDbCase()` to generate primary keys `'DRV-' || nextval('it_case_seq')` (`DRV-1001`, `DRV-1002`, ...).

---

### Table: `chat_sessions`
One row per Comm100 or synthetic harness conversation (`ON CONFLICT (chat_id) DO UPDATE`).

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `chat_id` | `TEXT` | `PRIMARY KEY` | Comm100 chat UUID or `harness-*` ID |
| `id` | `TEXT` | `NOT NULL` | Log entry ID (`log_...`) |
| `source` | `TEXT` | `NOT NULL` | `LIVE_CHAT_WEBHOOK`, `BOT_DIAGNOSE`, `BOT_DEFLECTED`, `BOT_TICKET` |
| `latest_event` | `TEXT` | `NOT NULL` | Latest event name (`ChatEnded`, `diagnoseEvaluated`, etc.) |
| `visitor_id` | `TEXT` | Nullable | Comm100 visitor UUID |
| `visitor_email` | `TEXT` | Nullable | Resolved email or `"Not Submitted"` |
| `visitor_name` | `TEXT` | Nullable | Display name or `"Visitor (Form Cancelled)"` |
| `department` | `TEXT` | Nullable | SAML department or `"N/A"` |
| `job_title` | `TEXT` | Nullable | SAML job title |
| `manager_email` | `TEXT` | Nullable | Manager email from SAML |
| `security_groups` | `JSONB` | `DEFAULT '[]'::jsonb` | Array of security group names |
| `drive` | `TEXT` | Nullable | Selected shared drive |
| `folder` | `TEXT` | Nullable | Selected or custom folder path |
| `operation` | `TEXT` | Nullable | Requested operation |
| `symptom` | `TEXT` | Nullable | Reported symptom |
| `description` | `TEXT` | Nullable | User free-text description |
| `diagnostic_result` | `TEXT` | Nullable | `CONFIRMED_ACCESS`, `CONFIRMED_DENIAL`, `INCONCLUSIVE`, or `N/A` |
| `diag_explanation` | `TEXT` | Nullable | Explanation returned by `evaluateAccess()` |
| `ticket_id` | `TEXT` | Nullable (Logical FK → `it_cases.id`) | `DRV-xxxx`, `"DEFLECTED"`, or `"N/A"` |
| `chat_transcript` | `TEXT` | Nullable | Raw transcript (`⊙`-delimited) |
| `client_info` | `JSONB` | `DEFAULT '{}'::jsonb` | `{ city, state, country, ip, currentUrl, referrerUrl }` |
| `tasks` | `JSONB` | `DEFAULT '[]'::jsonb` | Dashboard task metadata |
| `raw_payload` | `JSONB` | `DEFAULT '{}'::jsonb` | Latest raw webhook JSON payload |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Initial insert timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Updated on conflict |

---

### Table: `tool_calls`
Audit log of API / webhook calls (excludes `X-Caller: dashboard-ui` and `skipTelemetry` routes).

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | `call_<timestamp>_<rand>` |
| `chat_id` | `TEXT` | Nullable (Logical FK → `chat_sessions.chat_id`) | Indexed (`idx_tool_calls_chat_id`) |
| `method` | `TEXT` | `NOT NULL` | HTTP verb |
| `path` | `TEXT` | `NOT NULL` | Request path |
| `tool_name` | `TEXT` | `NOT NULL` | Logical tool name |
| `status_code` | `INTEGER` | `NOT NULL` | HTTP response status |
| `duration_ms` | `INTEGER` | `NOT NULL` | Handler duration (ms) |
| `request_query` | `JSONB` | Nullable | URL query object |
| `request_body` | `JSONB` | Nullable | Parsed JSON body |
| `response_body` | `JSONB` | Nullable | Captured JSON/text response |
| `http_meta` | `JSONB` | `DEFAULT '{}'::jsonb` | Ingress metadata (`protocol`, `host`, `userAgent`, `contentType`, `remoteIp`, `forwardedFor`, `xRequestId`) |
| `db_trace` | `JSONB` | `DEFAULT '[]'::jsonb` | Array of `{ targetDb, table, operation, detail }` |
| `called_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Indexed DESC (`idx_tool_calls_called_at`) |

**Indexes:**
- `idx_tool_calls_chat_id ON tool_calls(chat_id)`
- `idx_tool_calls_called_at ON tool_calls(called_at DESC)`

---

### Table: `it_cases`
IT Service Desk tickets created when self-service does not resolve an issue.

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `TEXT` | `PRIMARY KEY` | Generated via `'DRV-' || nextval('it_case_seq')` |
| `chat_id` | `TEXT` | Nullable (Logical FK → `chat_sessions.chat_id`) | Originating chat ID |
| `requester_email` | `TEXT` | `NOT NULL` | Requester email (`unknown@example.test` fallback) |
| `drive` | `TEXT` | `NOT NULL` | Shared drive |
| `folder` | `TEXT` | `NOT NULL` | Folder path |
| `symptom` | `TEXT` | `NOT NULL` | Access symptom |
| `operation` | `TEXT` | `NOT NULL` | Affected operation |
| `description` | `TEXT` | `NOT NULL` | Issue description |
| `diagnostic_result` | `TEXT` | `NOT NULL` | Verdict at creation |
| `approval_status` | `TEXT` | `NOT NULL DEFAULT 'AUTO_APPROVED'` | Policy approval state |
| `status` | `TEXT` | `NOT NULL DEFAULT 'OPEN'` | `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED` |
| `assigned_team` | `TEXT` | `NOT NULL DEFAULT 'IT Service Desk (Tier 1)'` | Assigned queue |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Created timestamp |
| `updated_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Updated on status change |

---

### Table: `it_case_history`
Immutable audit timeline per IT ticket.

| Column | Type | Constraints / Default | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `SERIAL` | `PRIMARY KEY` | Auto-increment ID |
| `case_id` | `TEXT` | `NOT NULL REFERENCES it_cases(id) ON DELETE CASCADE` | Enforced foreign key |
| `actor` | `TEXT` | `NOT NULL` | e.g., `System / Auto-Approval Engine`, `IT Service Desk (Dashboard UI)` |
| `action` | `TEXT` | `NOT NULL` | e.g., `Case Created`, `Status changed to CLOSED` |
| `note` | `TEXT` | `NOT NULL` | Audit note |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Event timestamp |

---

## 2. Remote Analytics Database (`SHARED_DRIVE_DB` → `shared_drive_db.events`)

Accessed via isolated `pg.Pool` (`connectionTimeoutMillis: 2000`, `statement_timeout: 2000`) in [`src/db/eventsDb.ts`](../src/db/eventsDb.ts). Disabled automatically when `NODE_ENV=test`.

### Table: `public.events`

| Column | Type | Notes |
| :--- | :--- | :--- |
| `id` | `BIGINT` / `SERIAL` | Server default `nextval('events_id_seq')` |
| `timestamp` | `TIMESTAMPTZ` | Server default `now()` |
| `service` | `TEXT` | Default `'comm100-shared-drive-poc'` |
| `event_type` | `TEXT` | `http_request`, `access_eval`, `case_deflected`, `case_created`, `comm100_webhook` |
| `verdict` | `TEXT` | Verdict, status code, `DEFLECTED`, or webhook event |
| `user_id` | `TEXT` | User email (or empty string) |
| `chat_id` | `TEXT` | Chat ID (used by `deleteEventRowsByChatPrefix()` for `harness-*` cleanup) |
| `request_id` | `TEXT` | `x-request-id` or generated call/log ID |
| `latency_ms` | `INTEGER` | Measured duration in ms |
| `metadata` | `JSONB` | Structured context payload |

---

## 3. Reset & Cleanup Behavior

- **Prefix Cleanup (`deleteDbSessionsByPrefix` / `deleteEventRowsByChatPrefix`):** Strictly validates `/^harness-[a-zA-Z0-9_-]{1,64}$/` and deletes matching `chat_id` rows inside a transaction (`it_cases`, `tool_calls`, `chat_sessions`, plus `events`). `it_case_history` cascades automatically from `it_cases`.
- **Full Reset (`truncateAllDbTables` / `scripts/clearDb.ts` / `POST /api/playwright/clear-db`):** Runs `TRUNCATE TABLE it_case_history, it_cases, tool_calls, chat_sessions RESTART IDENTITY CASCADE`, `ALTER SEQUENCE it_case_seq RESTART WITH 1001`, and `TRUNCATE TABLE events RESTART IDENTITY`.

