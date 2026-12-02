import { initDb, upsertChatSession, insertToolCall, createDbCase, getPool } from "./postgres.js";
import { getSamlUserByEmail } from "../data/samlUsers.js";

/**
 * One-time backfill of the David Kim / DRV-1001 session captured in task-1704.log
 * before PostgreSQL was enabled.
 */
async function main() {
  const ready = await initDb();
  if (!ready) {
    console.error("Database not ready. Check DATABASE_URL and PostgreSQL service.");
    process.exit(1);
  }

  const chatId = "80165162-d5ef-4219-b37f-8765af9d34d8";
  const user = getSamlUserByEmail("david.kim@example.test");
  const transcript =
    "Shared Drive Support POC has joined the chat.⊙Hi there! I'm an AI agent, here to help answer your questions.⊙[11:24:22] Visitor: Shared drive issue⊙Hello! I can help you report and diagnose your shared drive or folder access issue. Let's gather the details.⊙[11:24:54] Requester: david.kim@example.test\nShared Drive: Legal & Compliance (Box Enterprise)\nFolder: /Contracts\nOperation: Read (View files)\nSymptom: Folder Not Visible\nDescription: Thats it⊙Legal & Compliance (Box Enterprise)\nRead (View files)\nThats it\n\nCONFIRMED_ACCESS\n\nAccount (david.kim@example.test) already holds authorized 'read' grant via membership in 'SG-Legal-Team'. Access issue is likely local Windows Explorer cache or network drive sync.\n\n\n\n\n[Confirm & Submit]\n[Cancel]⊙[11:25:00] Visitor: Confirm & Submit⊙✅ Ticket {ticket_id} has been created successfully!Status: OPENAssigned: IT Service Desk  Our team has been notified and is reviewing your access.⊙";

  await createDbCase({
    id: "DRV-1001",
    chatId,
    requesterEmail: user.email,
    drive: "Legal & Compliance (Box Enterprise)",
    folder: "/Contracts",
    symptom: "Folder Not Visible",
    operation: "Read (View files)",
    description: "Thats it",
    diagnosticResult: "CONFIRMED_ACCESS",
    createdAt: "2026-11-26T11:25:01.521Z"
  });

  // Advance sequence past DRV-1001
  await getPool().query(`SELECT setval('it_case_seq', GREATEST((SELECT last_value FROM it_case_seq), 1001))`);

  await upsertChatSession({
    id: "log_backfill_david_kim",
    timestamp: "2026-11-26T11:25:10.149Z",
    source: "LIVE_CHAT_WEBHOOK",
    event: "ChatEnded",
    chatId,
    visitorId: "bc07c0e8-d4ca-4629-8adb-87b668e1b413",
    visitorEmail: user.email,
    visitorName: user.displayName,
    department: user.department,
    jobTitle: user.jobTitle,
    managerEmail: user.managerEmail,
    groups: user.groups,
    drive: "Legal & Compliance (Box Enterprise)",
    folder: "/Contracts",
    operation: "Read (View files)",
    symptom: "Folder Not Visible",
    description: "Thats it",
    diagnosticResult: "CONFIRMED_ACCESS",
    diagExplanation:
      "Account (david.kim@example.test) already holds authorized 'read' grant via membership in 'SG-Legal-Team'. Access issue is likely local Windows Explorer cache or network drive sync.",
    ticketId: "DRV-1001",
    chatTranscript: transcript,
    clientInfo: { city: "Bengaluru", country: "India", ip: "106.51.38.249" },
    tasks: [
      {
        id: "task_DRV-1001",
        title: "Remediate IT Case DRV-1001",
        assignedTo: "IT Service Desk Tier 1",
        actionRequired:
          "User (david.kim@example.test) holds valid Legal group grant. Resolve local credential cache or network drive sync.",
        status: "OPEN"
      }
    ],
    rawPayload: { event: "ChatEnded", chatId, backfilledFrom: "task-1704.log" }
  });

  await insertToolCall({
    id: "call_backfill_catalog_1",
    timestamp: "2026-11-26T11:24:43.629Z",
    method: "GET",
    path: "/api/catalog",
    toolName: "get_available_folders (/api/catalog)",
    statusCode: 200,
    durationMs: 2,
    requestQuery: { email: "david.kim@example.test" },
    responseBody: { department: "Legal", primary_drive: "Legal & Compliance (Box Enterprise)" }
  });

  await insertToolCall({
    id: "call_backfill_diagnose_1",
    timestamp: "2026-11-26T11:24:56.242Z",
    method: "POST",
    path: "/api/diagnose",
    toolName: "evaluate_access (/api/diagnose)",
    chatId,
    statusCode: 200,
    durationMs: 3,
    requestBody: { email: "david.kim@example.test", drive: "Legal & Compliance (Box Enterprise)", folder: "/Contracts" },
    responseBody: { result: "CONFIRMED_ACCESS", status: "SUCCESS" }
  });

  await insertToolCall({
    id: "call_backfill_cases_1",
    timestamp: "2026-11-26T11:25:01.521Z",
    method: "POST",
    path: "/api/cases",
    toolName: "create_it_case (/api/cases)",
    chatId,
    statusCode: 200,
    durationMs: 4,
    requestBody: { email: "david.kim@example.test", drive: "Legal & Compliance (Box Enterprise)", folder: "/Contracts" },
    responseBody: { ticket_id: "DRV-1001", status: "OPEN" }
  });

  await insertToolCall({
    id: "call_backfill_webhook_1",
    timestamp: "2026-11-26T11:25:10.150Z",
    method: "POST",
    path: "/api/comm100-webhook",
    toolName: "live_chat_webhook (/api/comm100-webhook)",
    chatId,
    statusCode: 200,
    durationMs: 4,
    requestBody: { event: "ChatEnded", chatId },
    responseBody: { status: "success", received: true }
  });

  console.log("[Backfill] Successfully imported David Kim / DRV-1001 session & tool calls into PostgreSQL.");
  await getPool().end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

