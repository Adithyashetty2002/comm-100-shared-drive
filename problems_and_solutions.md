# Problems & Solutions Log

Append-only engineering log documenting real issues, root causes, and verified fixes encountered in the Comm100 Shared-Drive & Folder Access POC.

---

## 1. Comm100 Webhook #1 JSON Template Breaks on Unescaped Backslashes
- **Symptom:** Submitting `O:\Policies` or `\\fileserver\finance` from the custom form into Comm100 resulted in `POST /api/diagnose` never arriving at the backend.
- **Root Cause:** Comm100's Webhook #1 JSON template interpolates `{!Variable.folder}` raw without JSON-escaping `\`, producing invalid JSON when folder values contain Windows backslashes.
- **Solution:** In automated Comm100 scenarios (`SCN-003` in `harness/scenarios/v1/scenarios.json`), select `Custom Path...` and enter `O:/Policies` (forward slash), which still triggers the `#oDriveAlert` warning banner and `INCONCLUSIVE` verdict while keeping Comm100's JSON payload valid. (Production note: Comm100 webhook payload templates should escape string variables.)

## 2. Option Button Clicks Matching Diagnostic Message Prose in Comm100 Widget
- **Symptom:** Playwright automation clicking `"Not Resolved - Raise Ticket"` inside `iframe#chat_window_container` risked matching the diagnostic guidance text (`"3. If your access is still blocked, select 'Not Resolved - Raise Ticket' below."`) instead of the clickable option button.
- **Root Cause:** `getByText("Not Resolved - Raise Ticket")` matches prose text nodes inside the bot's message bubble.
- **Solution:** `harness/comm100PreviewDriver.ts` locates quick-reply options specifically via button/link selectors (`button, [role="button"], a`) matching the exact trimmed regex `/^\s*Not Resolved - Raise Ticket\s*$/`.

## 3. Stale Visitor Email Cookies Leaking Onto Cancelled Forms
- **Symptom:** When a visitor opened the embedded form, cancelled without submitting, and ended the chat, the dashboard sometimes attributed the cancelled chat to an earlier test persona from the same browser session.
- **Root Cause:** Comm100's `ChatEnded` payload includes browser-cached `visitorInfo.email` / `Visitor.email` from prior chats.
- **Solution:** Added `resolveSubmittedSessionIdentity()` in `src/data/samlUsers.ts` so `LIVE_CHAT_WEBHOOK` resolution only trusts explicitly submitted/form/transcript/existing session emails and ignores browser visitor email cookies when the form was cancelled or not submitted (`Visitor (Form Cancelled)` / `Visitor (Form Not Submitted)`).

## 4. Duplicate IT Tickets from Repeated Resolution Clicks or Bot Retries
- **Symptom:** Calling `POST /api/resolve` or `POST /api/cases` twice for the same `chatId` could raise duplicate `DRV-xxxx` tickets.
- **Root Cause:** Non-idempotent case creation when Comm100 retries or a user clicks twice.
- **Solution:** `handleResolveOrCreateCase()` in `src/server.ts` checks `COMM100_LOGS` for an existing ticket on that `chatId` (`ticketId !== "N/A" && !== "DEFLECTED"`) and returns the existing `it_cases` record with `ticket_created: false` instead of inserting a duplicate.

## 5. Dashboard Operator Updates & Simulator Polls Polluting `tool_calls`
- **Symptom:** Operator ticket transitions (`PATCH /api/cases/:caseId`), dashboard auto-polling, and simulator endpoints inflated `tool_calls` metrics and logs.
- **Root Cause:** Global telemetry middleware logged every HTTP request indiscriminately.
- **Solution:** `src/dashboardHtml.ts` sends `X-Caller: dashboard-ui` on operator actions, and `src/server.ts` defines a `skipTelemetry` allowlist excluding `dashboard-ui`, `/dashboard`, `/metrics`, `/api/db-stats`, `/api/webhook-logs`, `/api/tool-calls`, `/api/test-cleanup`, and `/api/playwright/*`.

## 6. Comm100 Transcript Field Parsing (`⊙` Delimiter)
- **Symptom:** Extracting submitted fields from `ChatEnded` `chat_transcript` strings failed when Comm100 concatenated messages on a single line.
- **Root Cause:** Comm100 separates chat transcript turns/lines using `"⊙"` (`\u2299`) rather than standard newlines.
- **Solution:** Updated `parseTranscriptField()` in `src/server.ts` to split transcript text on `[\n\r\u2299]+` (plus `"⊙"`) before matching field prefixes.

## 7. Multi-Window Flashing During Sequential Live Comm100 Runs
- **Symptom:** Running multiple live Comm100 chats opened and closed separate Chrome windows on each chat, stealing desktop focus and breaking continuous video capture.
- **Root Cause:** Creating a fresh `browser.newContext()` per session in headed mode launches a separate OS window each time.
- **Solution:** `harness/comm100PreviewDriver.ts` enables `singleWindowMode` (`config.concurrency === 1 && config.headed`), reusing one browser context/page across the batch and clearing `localStorage`, `sessionStorage`, and cookies between attempts while recording a single continuous `batch_<runId>.webm`.

## 8. Sandbox Cleanup Terminating Background Floorplan Server
- **Symptom:** Running Floorplan's `open.mjs` inside the sandboxed terminal reported `http://127.0.0.1:4379`, which immediately returned "This site can't be reached" in the browser.
- **Root Cause:** Detached child processes (`floorplan/serve.mjs`) started inside a sandboxed command are terminated or isolated when the sandbox command exits.
- **Solution:** Run `open.mjs` outside the sandbox (`BypassSandbox: true`) when starting the persistent viewer server (as documented in Floorplan `SKILL.md`), or open `floorplan/index.html` directly.

