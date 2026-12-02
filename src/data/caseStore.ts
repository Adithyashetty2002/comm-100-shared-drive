export interface CaseRecord {
  id: string;
  requesterEmail: string;
  drive: string;
  folder: string;
  symptom: string;
  operation: string;
  description: string;
  diagnosticResult: string;
  approvalStatus: "AUTO_APPROVED";
  status: "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
  assignedTeam: string;
  createdAt: string;
  updatedAt: string;
  history: Array<{
    timestamp: string;
    actor: string;
    action: string;
    note: string;
  }>;
}

let caseCounter = 1000;
const cases: Map<string, CaseRecord> = new Map();

export function createCase(data: {
  requesterEmail?: string;
  drive: string;
  folder: string;
  symptom: string;
  operation: string;
  description: string;
  diagnosticResult?: string;
}): CaseRecord {
  caseCounter += 1;
  const caseId = `DRV-${caseCounter}`;
  const now = new Date().toISOString();

  const record: CaseRecord = {
    id: caseId,
    requesterEmail: data.requesterEmail || "unknown@example.test",
    drive: data.drive,
    folder: data.folder,
    symptom: data.symptom,
    operation: data.operation,
    description: data.description,
    diagnosticResult: data.diagnosticResult || "CONFIRMED_DENIAL",
    approvalStatus: "AUTO_APPROVED",
    status: "OPEN",
    assignedTeam: "IT Service Desk (Tier 1)",
    createdAt: now,
    updatedAt: now,
    history: [
      {
        timestamp: now,
        actor: "System / Auto-Approval Engine",
        action: "Case Created",
        note: "Submitted via Comm100 chat form. Policy Auto-Approval applied."
      }
    ]
  };

  cases.set(caseId, record);
  return record;
}

export function getCase(caseId: string): CaseRecord | undefined {
  return cases.get(caseId.toUpperCase());
}

export function listCases(): CaseRecord[] {
  return Array.from(cases.values()).reverse();
}

export function deleteCase(caseId: string): boolean {
  return cases.delete(caseId.toUpperCase());
}

export function clearAllCasesInMemory(): void {
  cases.clear();
  caseCounter = 1000;
}

export type CaseStatus = CaseRecord["status"];

const VALID_CASE_STATUSES: ReadonlySet<string> = new Set([
  "OPEN",
  "IN_PROGRESS",
  "RESOLVED",
  "CLOSED"
]);

const ALLOWED_TRANSITIONS: Record<CaseStatus, ReadonlySet<CaseStatus>> = {
  OPEN: new Set(["IN_PROGRESS", "RESOLVED", "CLOSED"]),
  IN_PROGRESS: new Set(["RESOLVED", "CLOSED"]),
  RESOLVED: new Set(["CLOSED"]),
  CLOSED: new Set()
};

export function isValidCaseStatus(status: string): status is CaseStatus {
  return VALID_CASE_STATUSES.has(status);
}

export function isValidCaseTransition(current: CaseStatus, next: CaseStatus): boolean {
  return ALLOWED_TRANSITIONS[current]?.has(next) ?? false;
}

export function updateCaseStatus(
  caseId: string,
  newStatus: CaseRecord["status"],
  note: string,
  actor: string
): CaseRecord | null {
  const existing = cases.get(caseId.toUpperCase());
  if (!existing) return null;
  if (!isValidCaseTransition(existing.status, newStatus)) {
    throw new Error(`Cannot transition case ${existing.id} from ${existing.status} to ${newStatus}`);
  }

  existing.status = newStatus;
  existing.updatedAt = new Date().toISOString();
  existing.history.push({
    timestamp: existing.updatedAt,
    actor,
    action: `Status changed to ${newStatus}`,
    note
  });
  return existing;
}

