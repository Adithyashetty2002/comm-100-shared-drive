import fs from "node:fs";
import path from "node:path";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  ShadingType,
  AlignmentType,
} from "docx";

function headerCell(text: string, widthPct: number): TableCell {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    shading: { fill: "1E3A5F", type: ShadingType.CLEAR },
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold: true, color: "FFFFFF", size: 20 })],
      }),
    ],
  });
}

function bodyCell(text: string, widthPct: number, bold = false, bg?: string): TableCell {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    ...(bg ? { shading: { fill: bg, type: ShadingType.CLEAR } } : {}),
    children: [
      new Paragraph({
        children: [new TextRun({ text, bold, size: 19 })],
      }),
    ],
  });
}

function buildTable(headers: string[], widths: number[], rows: string[][]): Table {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
      left: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
      right: { style: BorderStyle.SINGLE, size: 1, color: "CBD5E1" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "E2E8F0" },
      insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "E2E8F0" },
    },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h, i) => headerCell(h, widths[i])),
      }),
      ...rows.map((r, rIdx) =>
        new TableRow({
          children: r.map((cell, cIdx) =>
            bodyCell(cell, widths[cIdx], cIdx === 0, rIdx % 2 === 1 ? "F8FAFC" : undefined)
          ),
        })
      ),
    ],
  });
}

function codeBlock(lines: string[]): Paragraph[] {
  return lines.map(
    (line) =>
      new Paragraph({
        shading: { fill: "F1F5F9", type: ShadingType.CLEAR },
        spacing: { before: 0, after: 0, line: 240 },
        children: [
          new TextRun({
            text: line || " ",
            font: "Courier New",
            size: 16,
            color: "0F172A",
          }),
        ],
      })
  );
}

async function main() {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            heading: HeadingLevel.TITLE,
            alignment: AlignmentType.LEFT,
            children: [
              new TextRun({
                text: "PostgreSQL Database ER Diagram & Schema Guide",
                bold: true,
                color: "1E3A5F",
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [
              new TextRun({
                text: "Database: comm100_shared_drive   |   Owner: comm100_user   |   Source: src/db/postgres.ts",
                color: "475569",
                size: 20,
              }),
            ],
          }),

          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 200, after: 120 },
            children: [new TextRun({ text: "1. Entity-Relationship (ER) Diagram", bold: true })],
          }),
          ...codeBlock([
            "+-----------------------------------+          +-----------------------------------+",
            "|          chat_sessions            |          |            it_cases               |",
            "+-----------------------------------+          +-----------------------------------+",
            "| PK  chat_id          (TEXT)       |<----+--->| PK  id               (TEXT)       |",
            "|     id               (TEXT)       |     |    | FK* chat_id          (TEXT)       |",
            "|     visitor_email    (TEXT)       |     |    |     requester_email  (TEXT)       |",
            "|     visitor_name     (TEXT)       |     |    |     drive / folder   (TEXT)       |",
            "|     department       (TEXT)       |     |    |     diagnostic_result(TEXT)       |",
            "|     drive / folder   (TEXT)       |     |    |     approval_status  (TEXT)       |",
            "|     diagnostic_result(TEXT)       |     |    |     status           (TEXT)       |",
            "| FK* ticket_id        (TEXT) ------+-----+    |     assigned_team    (TEXT)       |",
            "|     chat_transcript  (TEXT)       |     |    +-----------------+-----------------+",
            "|     raw_payload      (JSONB)      |     |                      |",
            "+-----------------+-----------------+     |                      | 1 (ENFORCED FK:",
            "                  |                       |                      |    REFERENCES it_cases(id)",
            "                  | 1 (Logical FK)        |                      |    ON DELETE CASCADE)",
            "                  v *                     |                      v *",
            "+-----------------------------------+     |    +-----------------------------------+",
            "|            tool_calls             |     |    |         it_case_history           |",
            "+-----------------------------------+     |    +-----------------------------------+",
            "| PK  id               (TEXT)       |     |    | PK  id               (SERIAL)     |",
            "| FK* chat_id          (TEXT) [IDX] |-----+    | FK  case_id          (TEXT) NOT NULL",
            "|     method / path    (TEXT)       |          |     actor            (TEXT)       |",
            "|     tool_name        (TEXT)       |          |     action           (TEXT)       |",
            "|     status_code      (INTEGER)    |          |     note             (TEXT)       |",
            "|     duration_ms      (INTEGER)    |          |     created_at       (TIMESTAMPTZ)|",
            "|     request/response (JSONB)      |          +-----------------------------------+",
            "+-----------------------------------+",
            "",
            "Legend: PK = Primary Key | FK = Enforced Foreign Key (CASCADE) | FK* = Logical FK (nullable) | IDX = Index",
          ]),

          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 280, after: 120 },
            children: [new TextRun({ text: "2. How Every Table Is Related", bold: true })],
          }),
          buildTable(
            ["From (Child)", "To (Parent)", "Cardinality", "Key Enforcement", "Why"],
            [18, 18, 14, 18, 32],
            [
              [
                "it_case_history.case_id",
                "it_cases.id",
                "Many-to-One (N:1)",
                "Enforced FK (REFERENCES it_cases(id) ON DELETE CASCADE)",
                "Every audit row must belong to an existing ticket. Deleting a ticket automatically deletes its history.",
              ],
              [
                "tool_calls.chat_id",
                "chat_sessions.chat_id",
                "Many-to-One (N:0..1)",
                "Logical FK* (Indexed: idx_tool_calls_chat_id)",
                "Links every bot API call to its chat. Logical FK because GET /api/catalog or other calls can run before ChatEnded creates chat_sessions.",
              ],
              [
                "it_cases.chat_id",
                "chat_sessions.chat_id",
                "0..1 to 0..1",
                "Logical FK* (Nullable)",
                "Links a ticket back to its Comm100 chat. Nullable so tickets created via direct API/tests or before ChatEnded still succeed.",
              ],
              [
                "chat_sessions.ticket_id",
                "it_cases.id",
                "0..1 to 0..1",
                "Logical FK* (Nullable)",
                "Allows direct ticket lookup from a chat session. Nullable because users may end a chat without submitting a ticket.",
              ],
            ]
          ),

          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 280, after: 120 },
            children: [new TextRun({ text: "3. Detailed Table Schemas (PK & FK)", bold: true })],
          }),

          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 180, after: 80 },
            children: [new TextRun({ text: "3.1 chat_sessions", bold: true })],
          }),
          buildTable(
            ["Column", "Type", "Key / Constraint", "Purpose"],
            [22, 16, 24, 38],
            [
              ["chat_id", "TEXT", "PRIMARY KEY", "Unique Comm100 chat UUID."],
              ["id", "TEXT", "NOT NULL", "Internal webhook log ID."],
              ["source / latest_event", "TEXT", "NOT NULL", "Event source & latest event (e.g., ChatEnded)."],
              ["visitor_id / email / name", "TEXT", "Nullable", "Visitor identity & SAML email/name."],
              ["department / job_title / manager_email", "TEXT", "Nullable", "SAML directory context."],
              ["security_groups", "JSONB", "DEFAULT '[]'", "Array of AD security groups."],
              ["drive / folder / operation / symptom / description", "TEXT", "Nullable", "Captured shared-drive issue fields."],
              ["diagnostic_result / diag_explanation", "TEXT", "Nullable", "Diagnostic outcome & explanation."],
              ["ticket_id", "TEXT", "Logical FK* -> it_cases.id", "Linked DRV-xxxx ticket ID."],
              ["chat_transcript", "TEXT", "Nullable", "Full conversation transcript."],
              ["client_info / tasks / raw_payload", "JSONB", "DEFAULT '{}'/ '[]'", "Client IP/geo, tasks, and full webhook JSON."],
              ["created_at / updated_at", "TIMESTAMPTZ", "NOT NULL DEFAULT NOW()", "Creation & upsert timestamps."],
            ]
          ),

          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [new TextRun({ text: "3.2 tool_calls", bold: true })],
          }),
          buildTable(
            ["Column", "Type", "Key / Constraint", "Purpose"],
            [22, 16, 24, 38],
            [
              ["id", "TEXT", "PRIMARY KEY", "Unique tool-call ID."],
              ["chat_id", "TEXT", "Logical FK* -> chat_sessions.chat_id (IDX)", "Associated Comm100 chat UUID."],
              ["method / path / tool_name", "TEXT", "NOT NULL", "HTTP method, endpoint path, and resolved tool name."],
              ["status_code / duration_ms", "INTEGER", "NOT NULL", "HTTP status and latency in milliseconds."],
              ["request_query / request_body / response_body", "JSONB", "Nullable", "Captured request parameters and JSON response."],
              ["called_at", "TIMESTAMPTZ", "NOT NULL DEFAULT NOW() (IDX DESC)", "Timestamp of the API call."],
            ]
          ),

          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [new TextRun({ text: "3.3 it_cases (Sequence: it_case_seq START 1001)", bold: true })],
          }),
          buildTable(
            ["Column", "Type", "Key / Constraint", "Purpose"],
            [22, 16, 24, 38],
            [
              ["id", "TEXT", "PRIMARY KEY", "Ticket ID (DRV-1001, DRV-1002, ...) via it_case_seq."],
              ["chat_id", "TEXT", "Logical FK* -> chat_sessions.chat_id", "Originating Comm100 chat UUID (nullable)."],
              ["requester_email", "TEXT", "NOT NULL", "Requester email address."],
              ["drive / folder / symptom / operation / description", "TEXT", "NOT NULL", "Issue details submitted for the ticket."],
              ["diagnostic_result", "TEXT", "NOT NULL", "Diagnostic verdict at creation time."],
              ["approval_status", "TEXT", "NOT NULL DEFAULT 'AUTO_APPROVED'", "Policy approval decision."],
              ["status", "TEXT", "NOT NULL DEFAULT 'OPEN'", "Ticket lifecycle state (OPEN/IN_PROGRESS/RESOLVED/CLOSED)."],
              ["assigned_team", "TEXT", "NOT NULL DEFAULT 'IT Service Desk (Tier 1)'", "Assigned support team."],
              ["created_at / updated_at", "TIMESTAMPTZ", "NOT NULL DEFAULT NOW()", "Ticket creation & last update timestamps."],
            ]
          ),

          new Paragraph({
            heading: HeadingLevel.HEADING_2,
            spacing: { before: 200, after: 80 },
            children: [new TextRun({ text: "3.4 it_case_history", bold: true })],
          }),
          buildTable(
            ["Column", "Type", "Key / Constraint", "Purpose"],
            [22, 16, 24, 38],
            [
              ["id", "SERIAL", "PRIMARY KEY", "Auto-incrementing audit entry ID."],
              ["case_id", "TEXT", "ENFORCED FK -> it_cases(id) ON DELETE CASCADE", "Parent ticket ID (strictly enforced)."],
              ["actor", "TEXT", "NOT NULL", "Who performed the action (e.g., IT Service Desk (Dashboard UI))."],
              ["action", "TEXT", "NOT NULL", "Action taken (e.g., Case Created, Status changed to CLOSED)."],
              ["note", "TEXT", "NOT NULL", "Audit note or operator comment."],
              ["created_at", "TIMESTAMPTZ", "NOT NULL DEFAULT NOW()", "Timestamp of the history event."],
            ]
          ),

          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            spacing: { before: 260, after: 100 },
            children: [new TextRun({ text: "4. End-to-End Flow Across All 4 Tables", bold: true })],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: "1. Live Chat & Bot Actions: Comm100 calls /api/catalog and /api/diagnose -> each request is saved in tool_calls (linked by chat_id).",
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: "2. Ticket Submission: Confirm & Submit calls POST /api/cases -> creates DRV-xxxx in it_cases (with chat_id), inserts 'Case Created' into it_case_history (enforced FK case_id), and logs the call in tool_calls.",
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: "3. ChatEnded Webhook: POST /api/comm100-webhook upserts the full session, SAML profile, ticket_id, and chat_transcript into chat_sessions (PK chat_id) and logs the webhook in tool_calls.",
                size: 20,
              }),
            ],
          }),
          new Paragraph({
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: "4. Dashboard UI Status Update: Operator clicks a status button in /dashboard -> PATCH /api/cases/:caseId (with X-Caller: dashboard-ui) updates it_cases.status and appends an audit row to it_case_history without polluting tool_calls.",
                size: 20,
              }),
            ],
          }),
        ],
      },
    ],
  });

  const outPath = path.resolve(process.cwd(), "docs", "DATABASE_ER_DIAGRAM.docx");
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(outPath, buffer);
  console.log("Generated:", outPath);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

