export type DiagnosticResult =
  | "CONFIRMED_ACCESS"
  | "CONFIRMED_DENIAL"
  | "INCONCLUSIVE"
  | "LOOKUP_UNAVAILABLE";

interface AclRule {
  groupOrUser: string;
  allowedOperations: string[];
}

const MOCK_ACLS: Record<string, AclRule[]> = {
  "finance:/Reports": [
    { groupOrUser: "SG-Finance-Team", allowedOperations: ["read", "write", "save", "visibility"] },
    { groupOrUser: "SG-Finance-Viewers", allowedOperations: ["read", "visibility"] }
  ],
  "finance:/Invoices": [
    { groupOrUser: "SG-Finance-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "finance:/Budgets": [
    { groupOrUser: "SG-Finance-Team", allowedOperations: ["read", "visibility"] },
    { groupOrUser: "sarah.connor@example.test", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "hr:/Policies": [
    { groupOrUser: "SG-All-Employees", allowedOperations: ["read", "visibility"] },
    { groupOrUser: "SG-HR-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "hr:/Payroll": [
    { groupOrUser: "SG-HR-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "engineering:/Architecture": [
    { groupOrUser: "SG-Engineering-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "engineering:/Runbooks": [
    { groupOrUser: "SG-Engineering-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "engineering:/Release-Builds": [
    { groupOrUser: "SG-Engineering-Team", allowedOperations: ["read", "visibility"] }
  ],
  "legal:/Contracts": [
    { groupOrUser: "SG-Legal-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "legal:/NDAs": [
    { groupOrUser: "SG-Legal-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "legal:/Audit-Logs": [
    { groupOrUser: "SG-Legal-Team", allowedOperations: ["read", "visibility"] }
  ],
  "marketing:/Brand-Kit": [
    { groupOrUser: "SG-Marketing-Team", allowedOperations: ["read", "write", "save", "visibility"] },
    { groupOrUser: "SG-All-Employees", allowedOperations: ["read", "visibility"] }
  ],
  "marketing:/Campaigns": [
    { groupOrUser: "SG-Marketing-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "marketing:/Press-Releases": [
    { groupOrUser: "SG-Marketing-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ],
  "legacy:\\\\fileserver\\finance": [
    { groupOrUser: "SG-Finance-Team", allowedOperations: ["read", "write", "save", "visibility"] }
  ]
};

export interface DepartmentCatalog {
  department: string;
  primary_drive: string;
  secondary_drive?: string;
  drives: string[];
  drive_folders: Record<string, string[]>;
  folders: string[];
  default_operation: string;
}

const DEPARTMENT_CATALOGS: Record<string, DepartmentCatalog> = {
  finance: {
    department: "Finance",
    primary_drive: "Finance Share (M365)",
    secondary_drive: "O: Drive (Network File Share)",
    drives: ["Finance Share (M365)", "O: Drive (Network File Share)"],
    drive_folders: {
      "Finance Share (M365)": ["/Reports", "/Invoices", "/Budgets", "Custom Path..."],
      "O: Drive (Network File Share)": ["\\\\fileserver\\finance", "O:\\Reports", "Custom Path..."]
    },
    folders: ["/Reports", "/Invoices", "/Budgets", "Custom Path..."],
    default_operation: "Write (Edit files)"
  },
  hr: {
    department: "Human Resources",
    primary_drive: "HR Documents (Google Drive)",
    secondary_drive: "O: Drive (Network File Share)",
    drives: ["HR Documents (Google Drive)", "O: Drive (Network File Share)"],
    drive_folders: {
      "HR Documents (Google Drive)": ["/Policies", "/Payroll", "Custom Path..."],
      "O: Drive (Network File Share)": ["\\\\fileserver\\hr", "O:\\Policies", "Custom Path..."]
    },
    folders: ["/Policies", "/Payroll", "Custom Path..."],
    default_operation: "Read (View files)"
  },
  engineering: {
    department: "Engineering",
    primary_drive: "Engineering Vault (SharePoint)",
    secondary_drive: "O: Drive (Network File Share)",
    drives: ["Engineering Vault (SharePoint)", "O: Drive (Network File Share)"],
    drive_folders: {
      "Engineering Vault (SharePoint)": ["/Architecture", "/Runbooks", "/Release-Builds", "Custom Path..."],
      "O: Drive (Network File Share)": ["\\\\fileserver\\eng", "O:\\Builds", "Custom Path..."]
    },
    folders: ["/Architecture", "/Runbooks", "/Release-Builds", "Custom Path..."],
    default_operation: "Write (Edit files)"
  },
  legal: {
    department: "Legal",
    primary_drive: "Legal & Compliance (Box Enterprise)",
    drives: ["Legal & Compliance (Box Enterprise)"],
    drive_folders: {
      "Legal & Compliance (Box Enterprise)": ["/Contracts", "/NDAs", "/Audit-Logs", "Custom Path..."]
    },
    folders: ["/Contracts", "/NDAs", "/Audit-Logs", "Custom Path..."],
    default_operation: "Read (View files)"
  },
  marketing: {
    department: "Marketing",
    primary_drive: "Marketing Assets (Google Drive)",
    drives: ["Marketing Assets (Google Drive)"],
    drive_folders: {
      "Marketing Assets (Google Drive)": ["/Brand-Kit", "/Campaigns", "/Press-Releases", "Custom Path..."]
    },
    folders: ["/Brand-Kit", "/Campaigns", "/Press-Releases", "Custom Path..."],
    default_operation: "Write (Edit files)"
  }
};

export function getDepartmentCatalog(departmentInput: string): DepartmentCatalog {
  const dept = (departmentInput || "").toLowerCase();
  if (dept.includes("hr") || dept.includes("human")) return DEPARTMENT_CATALOGS.hr;
  if (dept.includes("eng")) return DEPARTMENT_CATALOGS.engineering;
  if (dept.includes("legal")) return DEPARTMENT_CATALOGS.legal;
  if (dept.includes("market")) return DEPARTMENT_CATALOGS.marketing;
  return DEPARTMENT_CATALOGS.finance;
}

export function evaluateAccess(
  userEmail: string,
  userGroups: string[],
  driveInput: string,
  folderPath: string,
  operationInput: string
): { result: DiagnosticResult; explanation: string } {
  const normDrive = driveInput.toLowerCase();
  const driveId = normDrive.includes("hr")
    ? "hr"
    : normDrive.includes("eng")
    ? "engineering"
    : normDrive.includes("legal")
    ? "legal"
    : normDrive.includes("market")
    ? "marketing"
    : normDrive.includes("o:") || normDrive.includes("legacy") || normDrive.includes("network")
    ? "legacy"
    : "finance";

  const normOp = operationInput.toLowerCase();
  const op = normOp.includes("write") || normOp.includes("edit")
    ? "write"
    : normOp.includes("save") || normOp.includes("create")
    ? "save"
    : normOp.includes("visibility")
    ? "visibility"
    : "read";

  const normalizedFolder = folderPath.startsWith("/") || folderPath.startsWith("\\")
    ? folderPath
    : "/" + folderPath;

  // SOW Caveat: Unconfirmed drive mapping check
  if (driveId === "legacy" && !normalizedFolder.startsWith("\\\\")) {
    return {
      result: "INCONCLUSIVE",
      explanation: "Notice: Drive letter 'O:' platform is UNCONFIRMED. Path must be resolved before automated remediation. Routed for manual helpdesk review."
    };
  }

  const aclKey = `${driveId}:${normalizedFolder}`;
  const rules = MOCK_ACLS[aclKey];

  if (!rules) {
    return {
      result: "INCONCLUSIVE",
      explanation: `No direct ACL rule found for '${normalizedFolder}'. Routed to Tier 2 support for manual access verification.`
    };
  }

  for (const rule of rules) {
    const userMatches =
      rule.groupOrUser === userEmail || userGroups.includes(rule.groupOrUser);

    if (userMatches) {
      if (rule.allowedOperations.includes(op)) {
        return {
          result: "CONFIRMED_ACCESS",
          explanation: `Account (${userEmail}) already holds authorized '${op}' grant via membership in '${rule.groupOrUser}'. Access issue is likely local Windows Explorer cache or network drive sync.`
        };
      } else {
        return {
          result: "CONFIRMED_DENIAL",
          explanation: `Account (${userEmail}) is in group '${rule.groupOrUser}', which is restricted to [${rule.allowedOperations.join(", ")}]. You lack '${op}' permission on '${normalizedFolder}'.`
        };
      }
    }
  }

  return {
    result: "CONFIRMED_DENIAL",
    explanation: `Account (${userEmail}) holds no matching membership in required security groups for '${normalizedFolder}'. Access request requires approval.`
  };
}

export interface DynamicResolutionGuidance {
  can_self_resolve: boolean;
  recommended_action: "SELF_RESOLVE" | "REQUEST_APPROVAL" | "MANUAL_REVIEW";
  remediation_steps: string[];
  chat_message: string;
  primary_option: string;
  secondary_option: string;
}

export function buildDynamicResolutionGuidance(
  driveInput: string,
  folderPath: string,
  diag: { result: DiagnosticResult; explanation: string },
  managerEmail?: string,
  operationInput?: string,
  descriptionInput?: string
): DynamicResolutionGuidance {
  const normDrive = (driveInput || "").toLowerCase();
  const summaryLines = [
    `Drive: ${driveInput}`,
    `Folder: ${folderPath}`,
    ...(operationInput ? [`Operation: ${operationInput}`] : []),
    ...(descriptionInput ? [`Description: ${descriptionInput}`] : []),
    `Diagnostic: ${diag.result}`
  ].join("\n");

  if (diag.result === "CONFIRMED_ACCESS") {
    let steps: string[];
    if (normDrive.includes("o:") || normDrive.includes("legacy") || normDrive.includes("network")) {
      steps = [
        "1. Open Windows Credential Manager and remove stale SMB credentials for the file server.",
        "2. Disconnect and remap the network drive using the full UNC path, or run 'gpupdate /force'.",
        `3. Re-open File Explorer and test access to ${folderPath}.`
      ];
    } else if (normDrive.includes("google")) {
      steps = [
        "1. Sign out of Google Drive and sign back in with your corporate SSO account.",
        `2. Open 'Shared drives' (not 'My Drive') and refresh ${folderPath}.`,
        "3. Test in an incognito window or clear browser cache if using the web client."
      ];
    } else if (normDrive.includes("box")) {
      steps = [
        "1. Sign out of Box Drive / Box Web and re-authenticate via corporate SSO.",
        "2. Restart the Box Drive desktop sync client from the system tray.",
        `3. Re-open ${folderPath} and verify access.`
      ];
    } else {
      steps = [
        "1. Sign out of Microsoft 365 / OneDrive / SharePoint and sign back in with corporate SSO.",
        `2. Pause and resume OneDrive sync, or open ${folderPath} directly in SharePoint Web.`,
        "3. Clear cached credentials in Windows Credential Manager if prompted."
      ];
    }

    return {
      can_self_resolve: true,
      recommended_action: "SELF_RESOLVE",
      remediation_steps: steps,
      chat_message:
        `${summaryLines}\n\n` +
        `Finding: ${diag.explanation}\n\n` +
        `Try these quick steps to resolve this right now (no IT ticket needed if this works):\n` +
        steps.join("\n"),
      primary_option: "Issue Resolved (No Ticket Needed)",
      secondary_option: "Not Resolved - Raise Ticket"
    };
  }

  if (diag.result === "CONFIRMED_DENIAL") {
    const approver = managerEmail ? ` (${managerEmail})` : "";
    const steps = [
      `1. Double-check whether you only need Read/View access or meant a different folder in ${driveInput}.`,
      `2. If you specifically need this permission, confirm with your manager${approver} or try re-authenticating if your group membership was recently updated.`,
      "3. If your access is still blocked, select 'Not Resolved - Raise Ticket' below."
    ];
    return {
      can_self_resolve: true,
      recommended_action: "SELF_RESOLVE",
      remediation_steps: steps,
      chat_message:
        `${summaryLines}\n\n` +
        `Finding: ${diag.explanation}\n\n` +
        `Before raising a ticket, please check these steps:\n` +
        steps.join("\n"),
      primary_option: "Issue Resolved (No Ticket Needed)",
      secondary_option: "Not Resolved - Raise Ticket"
    };
  }

  const steps = [
    "1. Verify the exact UNC path (e.g. \\\\fileserver\\share) or full folder URL and try opening it directly.",
    "2. Sign out and back in or check if the drive letter is mapped on VPN.",
    "3. If you still cannot access it, select 'Not Resolved - Raise Ticket' below."
  ];
  return {
    can_self_resolve: true,
    recommended_action: "SELF_RESOLVE",
    remediation_steps: steps,
    chat_message:
      `${summaryLines}\n\n` +
      `Finding: ${diag.explanation}\n\n` +
      `Before raising a ticket, please check these steps:\n` +
      steps.join("\n"),
    primary_option: "Issue Resolved (No Ticket Needed)",
    secondary_option: "Not Resolved - Raise Ticket"
  };
}

export function isResolvedInChatChoice(choiceInput: unknown, explicitFlag?: unknown): boolean {
  if (explicitFlag === true) return true;
  const rawChoice = String(choiceInput || "").trim().toLowerCase();
  if (!rawChoice) return false;
  if (
    rawChoice.includes("not resolved") ||
    rawChoice.includes("unresolved") ||
    rawChoice.includes("still not working") ||
    rawChoice.includes("raise") ||
    rawChoice.includes("confirm & submit")
  ) {
    return false;
  }
  if (rawChoice === "true" || rawChoice === "deflect" || rawChoice === "self_resolved") return true;
  return rawChoice.includes("resolved") || rawChoice.includes("fixed") || rawChoice.includes("no ticket");
}

