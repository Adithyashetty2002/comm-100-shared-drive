# Technical Design

## 1. Identity Resolution & Cancelled-Form Cookie Guard

Implemented in [`src/data/samlUsers.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/data/samlUsers.ts):

- **Mock SAML Store (`MOCK_SAML_USERS`):** 6 deterministic corporate personas across 5 departments:
  - `alex.turner@example.test` — Finance (`SG-Finance-Team`, `SG-All-Employees`)
  - `jordan.lee@example.test` — Finance (`SG-Finance-Viewers`, `SG-All-Employees`)
  - `taylor.swift@example.test` — Human Resources (`SG-HR-Team`, `SG-All-Employees`)
  - `maya.patel@example.test` — Engineering (`SG-Engineering-Team`, `SG-All-Employees`)
  - `david.kim@example.test` — Legal (`SG-Legal-Team`, `SG-All-Employees`)
  - `priya.nair@example.test` — Marketing (`SG-Marketing-Team`, `SG-All-Employees`)
- **Unknown / Guest Fallback (`getSamlUserByEmail`):** Empty email returns `Guest User` (`department: "Unassigned"`, `groups: ["SG-All-Employees"]`); unknown non-empty emails return `department: "General"`, `groups: ["SG-All-Employees"]` (never elevated to Finance).
- **Cancelled-Form Identity Isolation (`resolveSubmittedSessionIdentity`):**
  - Only accepts explicitly submitted/form/transcript/existing session emails (`explicitEmail` → `formEmail` → `transcriptEmail` → `existingEmail`), ignoring `N/A` and `Not Submitted`.
  - Browser visitor email cookies from `body.visitorInfo.email` / `body.Visitor.email` are **not** used to assign identity when the form was cancelled or never submitted.
  - Abandoned chats resolve to `visitorEmail: "Not Submitted"`, `department: "N/A"`, and `visitorName: "Visitor (Form Cancelled)"` (when transcript contains `"Visitor has cancelled the form"`) or `"Visitor (Form Not Submitted)"`.

---

## 2. Dynamic Catalog, ACL Evaluation & Self-Service Guidance

Implemented in [`src/data/drivesAndAcls.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/data/drivesAndAcls.ts):

- **Department Catalogs (`getDepartmentCatalog`):** Returns `primary_drive`, optional `secondary_drive`, `drives`, per-drive `drive_folders`, and `default_operation` for Finance, HR, Engineering, Legal, and Marketing.
- **ACL Evaluation (`evaluateAccess`):**
  1. Maps `driveInput` to `hr | engineering | legal | marketing | legacy | finance`.
  2. Normalizes `operationInput` to `write | save | visibility | read` and prefixes `/` if missing (unless starting with `\`).
  3. **SOW `O:` Drive Caveat:** If `driveId === "legacy"` and `!normalizedFolder.startsWith("\\\\")`, immediately returns `INCONCLUSIVE` because drive letter `O:` platform mapping is unconfirmed.
  4. **ACL Lookup (`MOCK_ACLS["<driveId>:<normalizedFolder>"]`):**
     - Missing rule → `INCONCLUSIVE` (routed to Tier 2 manual verification).
     - Matching user/group rule includes `op` → `CONFIRMED_ACCESS`.
     - Matching user/group rule lacks `op` or no matching group → `CONFIRMED_DENIAL`.
- **Dynamic Resolution Guidance (`buildDynamicResolutionGuidance`):**
  - Returns `recommended_action: "SELF_RESOLVE"` (`can_self_resolve: true`) across all three verdicts so the user always sees tailored troubleshooting steps before escalating, with uniform quick-reply labels:
    - `primary_option`: `"Issue Resolved (No Ticket Needed)"`
    - `secondary_option`: `"Not Resolved - Raise Ticket"`

---

## 3. Embedded Form & Postmate Bridge (`GET /form/request`)

Implemented in [`src/server.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/server.ts#L1173-L1535):

- Listens immediately for `postmate: "handshake"` and replies with `handshake-reply` (`application/x-postmate-v1+json`).
- Debounces email input (`400ms`) and `change` events to fetch `GET /api/catalog?email=...&chatId=...`, dynamically populating `#drive` and `#folder` dropdowns.
- Selecting an `O:` drive reveals `#oDriveAlert`; selecting `Custom Path...` reveals `#folderManual` and marks it `required`.
- On submit:
  1. Sends non-blocking telemetry to `POST /api/form-submit-log`.
  2. Emits `setValue` (`bot.variable`) via Postmate and `BotJavaScriptSDK.set` for both capitalized (`Drive`, `Folder`, `Operation`, `Symptom`, `Description`, `Email`) and lowercase keys.
  3. Emits `bot.sendForm.submit` with the formatted summary text, then after `250ms` emits `bot.sendForm.close` so Comm100 treats the form as completed rather than cancelled.

---

## 4. Ticket Lifecycle, Idempotency & Telemetry Filtering

Implemented in [`src/data/caseStore.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/data/caseStore.ts), [`src/db/postgres.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/db/postgres.ts), and [`src/server.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/server.ts):

- **Resolution & Escalation (`handleResolveOrCreateCase` on `POST /api/resolve` and `POST /api/cases`):**
  - Calls `isResolvedInChatChoice()`: matches `resolved === true`, `resolved_in_chat === true`, or text containing `resolved` (excluding `not resolved` / `unresolved`) or `deflect` / `no ticket`.
  - **Deflected:** Increments `cases_deflected_total`, upserts `chat_sessions` (`ticketId: "DEFLECTED"`, task status `DEFLECTED`), logs `case_deflected` to `events`, and returns `ticket_created: false`.
  - **Idempotency:** Checks `COMM100_LOGS` by `chatId` for an existing ticket (`ticketId !== "N/A" && !== "DEFLECTED"`). If found, returns the existing case with `ticket_created: false`.
  - **Creation:** Generates `DRV-1001+` via `it_case_seq` (or in-memory counter), sets `approvalStatus: "AUTO_APPROVED"` and `status: "OPEN"`, inserts immutable `"Case Created"` row in `it_case_history`, increments `cases_created_total`, and logs `case_created`.
- **Strict State Machine (`ALLOWED_TRANSITIONS`):**
  - `OPEN` → `IN_PROGRESS | RESOLVED | CLOSED`
  - `IN_PROGRESS` → `RESOLVED | CLOSED`
  - `RESOLVED` → `CLOSED`
  - `CLOSED` → `{}` (terminal lock; `PATCH /api/cases/:caseId` returns HTTP `409`).
- **Transcript Parsing (`parseTranscriptField`):** Splits Comm100 transcripts on `"⊙"` (`\u2299`) to extract labeled form fields (`Requester:`, `Shared Drive:`, `Folder:`, `Operation:`, `Symptom:`, `Description:`) and diagnostic verdicts.

---

## 5. Helpdesk Dashboard & Embedded Playwright Workspace

Implemented in [`src/dashboardHtml.ts`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/src/dashboardHtml.ts) and [`harness/`](file:///home/adithyak/.gemini/antigravity/scratch/comm100-shared-drive-poc/harness/):

- **3-Panel Support Console:**
  - **Left Panel (`panel1`):** Chat Outcomes (`All Chats`, `Tickets Raised`, `Resolved in Chat`, `Form Cancelled`), Ticket Lifecycle (`Open`, `In Progress`, `Resolved`, `Closed`), Access Diagnostics (`Confirmed Access`, `Access Denied`, `Inconclusive`), and `Workspace -> Simulate Chats`.
  - **Middle Panel (`panel2`):** Live search + department filter stream of sessions.
  - **Right Panel (`panel3`):** 5 per-session tabs (`Overview`, `Web / HTTPS`, `Tool Calls`, `Metadata`, `Transcript`) plus strict ticket status action buttons (disabled when `CLOSED`).
- **Playwright Harness (`harness/`):**
  - **Two Execution Drivers:**
    - `harness/runner.ts`: Local Postmate host + `/form/request` + webhook calls + `/dashboard` verification; supports `--resume <runId>` and `--cleanup` (`harness-*` prefix).
    - `harness/comm100PreviewDriver.ts`: Drives live Comm100 Preview widget (`iframe#chat_window_container` / `iframe#side_window_container`), matches option buttons by exact button role/text regex `^\s*Not Resolved - Raise Ticket\s*$`, correlates real `chatId`s via `/api/webhook-logs`, and reuses one calm Chrome window when `concurrency === 1 && headed === true` (clearing cookies/storage per chat).
  - **Evidence & Reporting (`schema.ts`, `redaction.ts`, `importer.ts`):**
    - Writes `manifest.json`, `sessions.jsonl`, `steps.jsonl` (`v1.0.0`), separating `renderedOutput`, `httpEvidence`, `downstreamEffects`, `expected`, `observed`, `correlations.kind` (`observed` vs `inferred`), `ambiguity`, and `evaluatorOutput: null`.
    - Scrubs sensitive headers, bearer tokens, non-localhost IPs, and non-`.test` emails; masks DOM fields before screenshots (`DOM_MASK_SCRIPT` / `DOM_UNMASK_SCRIPT`).
    - `importer.ts` deduplicates `(attemptId, stepId)`, verifies round-trip fidelity, and generates `qualification-report.json` / `.md`.

