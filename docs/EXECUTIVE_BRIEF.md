# Executive Brief: Comm100 Shared-Drive & Folder Access POC

**Status:** Functional POC Complete & Verified  
**Last Updated:** 2026-12-01  
**Target Use Case:** Automated employee triage, self-service deflection, and structured IT ticket escalation for shared-drive and folder access issues.

---

## 1. Business Problem & POC Objective

Shared-drive and folder access requests ("I can't open `/Reports`", "Permission denied on `/Invoices`", "Missing `O:` drive folder") generate repetitive Tier 1 IT Service Desk tickets with incomplete details.

This POC proves an end-to-end **self-service-first** flow inside Comm100 Live Chat:
1. **Dynamic Context Capture:** An embedded form (`GET /form/request`) resolves the employee's department and available drives/folders as they type their email, preventing invalid or generic submissions.
2. **Automated Permission Diagnosis:** Before raising a ticket, the backend checks the employee's security groups against folder ACL rules (`CONFIRMED_ACCESS`, `CONFIRMED_DENIAL`, or `INCONCLUSIVE`) and returns drive-specific troubleshooting steps directly in chat.
3. **Ticket Deflection vs. Escalation:**
   - If self-service resolves the issue, the chat is recorded as **`DEFLECTED`** with **zero IT ticket created** (`cases_deflected_total` incremented).
   - If unresolved, a single **idempotent IT case (`DRV-1001+`)** is created with full diagnostic findings, transcript, and HTTP/DB audit trace (`cases_created_total` incremented).
4. **End-to-End Helpdesk Visibility & Automated QA:** IT operators review sessions, transcripts, and per-chat API traces in the 3-panel Helpdesk Console (`/dashboard`), and can launch repeatable Playwright browser batches (with `.webm` video recording) directly from **Workspace → Simulate Chats**.

---

## 2. What Is Live vs. Simulated in This POC

| Capability | POC Implementation | Status | Production Replacement Path |
| :--- | :--- | :--- | :--- |
| **Employee Chat UI** | Live Comm100 Preview Widget (`siteId=90009174`, `botId=796c9afc-...`) | **Live** | Production Comm100 tenant & campaign |
| **Dynamic Request Form** | Express HTML/JS + Postmate SDK (`GET /form/request`) | **Live** | Same form hosted behind corporate HTTPS ingress |
| **Backend Orchestration** | Node.js + Express + TypeScript (`src/server.ts`) | **Live** | Containerized service behind corporate API gateway |
| **Operational & Audit DB** | PostgreSQL `comm100_shared_drive` (`chat_sessions`, `tool_calls`, `it_cases`, `it_case_history`) | **Live** | Managed PostgreSQL (RDS / Cloud SQL) |
| **Telemetry & Metrics** | Remote `shared_drive_db.events` + Prometheus `/metrics` | **Live** | Central Prometheus / Grafana + SIEM |
| **QA & Video Simulation** | Playwright (`harness/`) + `/dashboard` Simulator UI | **Live** | CI/CD smoke suite + scheduled synthetic checks |
| **Public Ingress** | Cloudflare Quick Tunnel (`trycloudflare.com`) | **POC Ingress** | Dedicated reverse proxy / WAF / custom domain TLS |
| **SAML / Identity Directory** | 6 deterministic mock personas (`src/data/samlUsers.ts`) | **Mocked** | Live SAML SSO claims + Entra ID / Okta directory lookup |
| **Drive & ACL Engine** | In-code department catalogs & `MOCK_ACLS` (`src/data/drivesAndAcls.ts`) | **Mocked** | Microsoft Graph (M365/SharePoint), Google Drive API, Box API, AD/SMB |
| **ITSM Ticketing** | Local `it_cases` table (`DRV-1001+`) + `/dashboard` lifecycle | **Mocked** | ServiceNow / Jira Service Management API integration |

---

## 3. Implemented Capabilities & Guardrails

- **Multi-Department Catalogs:** Supports Finance (M365 + `O:` Drive), HR (Google Drive + `O:` Drive), Engineering (SharePoint + `O:` Drive), Legal (Box Enterprise), and Marketing (Google Drive).
- **Three Diagnostic Outcomes:**
  - `CONFIRMED_ACCESS`: User already has permissions; provides cache/sync/Credential Manager remediation steps.
  - `CONFIRMED_DENIAL`: User lacks required group or operation grant; identifies manager approver and self-check steps.
  - `INCONCLUSIVE`: Triggered for unconfirmed `O:` drive letter paths (non-UNC) or unmapped custom folders; routes to manual Tier 2 review.
- **Data Integrity & Reliability Controls:**
  - **Cancelled Form Isolation:** `resolveSubmittedSessionIdentity()` ignores stale Comm100 browser visitor cookies when a visitor cancels or abandons the form.
  - **Duplicate Ticket Prevention:** `handleResolveOrCreateCase()` enforces one ticket per `chatId` (subsequent calls return the existing `DRV-xxxx` case).
  - **Strict Case State Machine:** Enforces `OPEN -> IN_PROGRESS -> RESOLVED -> CLOSED` and rejects changes to `CLOSED` tickets with HTTP `409`.
  - **Telemetry Hygiene:** Dashboard operator actions (`X-Caller: dashboard-ui`) and simulator APIs do not pollute `tool_calls`.

---

## 4. Verified Baseline (QA & Simulation Coverage)

- **Security / Dependency Audit:** `npm audit` — `0` vulnerabilities.
- **Static Type Check:** `npm run typecheck` (`tsc --noEmit`) — `0` errors.
- **Automated Test Suite:** `npm test` — `19/19` passing across `tests/api.smoke.test.ts` and `tests/harness.test.ts`.
- **Automated Browser Qualification (`harness/`):**
  - Covers `8` core scenarios (`SCN-001`–`SCN-008`): routine deflection, full ticket lifecycle + `409` lock, `O:` drive caveat, missing custom path recovery, guest denial, Legal write restriction, form cancellation, and mid-form persona switching.
  - Previously verified at `1`, `20` (`112/112` steps), and `100` (`552/552` steps) local sessions at `100%` completeness, transport, behavior match, downstream verification, and round-trip fidelity, plus live Comm100 video-recorded runs.

---

## 5. Known Limitations & Risks Before Production

1. **Unauthenticated POC Endpoints:** Endpoints (`/api/*`, `/dashboard`, `/api/playwright/*`, including `/api/playwright/clear-db`) currently have no authentication/RBAC or Comm100 webhook signature enforcement (`COMM100_VERIFICATION_TOKEN` is in `.env.example` but not yet enforced by middleware).
2. **Comm100 Webhook JSON Escaping Caveat:** Comm100's Webhook #1 JSON template fails silently if `{!Variable.folder}` contains an unescaped Windows backslash (e.g., `O:\Policies`). Forward-slash or sanitized paths (`O:/Policies`) work cleanly; production Comm100 workflow templates must sanitize or escape string variables.
3. **Ephemeral Tunnel:** `trycloudflare.com` quick tunnels change URL on restart and are not suitable for production traffic.
4. **Hardening Needed for Scale:** Before production rollout, add Express auth/RBAC, webhook HMAC/token validation, rate limiting, and real directory/ITSM connectors.

---

## 6. Recommended Next Steps to Production

1. **Phase A — Security Hardening:** Enforce webhook verification, add SSO/RBAC on `/dashboard`, disable or restrict `/api/playwright/clear-db` and `/api/test-cleanup` in non-dev environments, and move to permanent TLS ingress.
2. **Phase B — Identity & Storage Connectors:** Replace `MOCK_SAML_USERS` with SAML assertions / Entra ID and replace `MOCK_ACLS` with read-only Microsoft Graph / Google / Box / SMB permission queries.
3. **Phase C — ITSM Integration:** Connect `handleResolveOrCreateCase()` and `PATCH /api/cases/:caseId` to ServiceNow or Jira Service Management so `DRV-xxxx` tickets sync bidirectionally.

