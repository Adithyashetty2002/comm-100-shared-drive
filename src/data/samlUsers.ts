export interface SamlUser {
  id: string;
  email: string;
  displayName: string;
  department: string;
  jobTitle: string;
  managerEmail: string;
  groups: string[];
}

export const MOCK_SAML_USERS: Record<string, SamlUser> = {
  "alex.turner@example.test": {
    id: "usr_101",
    email: "alex.turner@example.test",
    displayName: "Alex Turner",
    department: "Finance",
    jobTitle: "Senior Financial Analyst",
    managerEmail: "sarah.connor@example.test",
    groups: ["SG-Finance-Team", "SG-All-Employees"]
  },
  "jordan.lee@example.test": {
    id: "usr_102",
    email: "jordan.lee@example.test",
    displayName: "Jordan Lee",
    department: "Finance",
    jobTitle: "Finance Intern / Contractor",
    managerEmail: "sarah.connor@example.test",
    groups: ["SG-Finance-Viewers", "SG-All-Employees"]
  },
  "taylor.swift@example.test": {
    id: "usr_103",
    email: "taylor.swift@example.test",
    displayName: "Taylor Swift",
    department: "Human Resources",
    jobTitle: "People Operations Manager",
    managerEmail: "chief.people@example.test",
    groups: ["SG-HR-Team", "SG-All-Employees"]
  },
  "maya.patel@example.test": {
    id: "usr_104",
    email: "maya.patel@example.test",
    displayName: "Maya Patel",
    department: "Engineering",
    jobTitle: "Staff Platform Engineer",
    managerEmail: "vp.eng@example.test",
    groups: ["SG-Engineering-Team", "SG-All-Employees"]
  },
  "david.kim@example.test": {
    id: "usr_105",
    email: "david.kim@example.test",
    displayName: "David Kim",
    department: "Legal",
    jobTitle: "Corporate Counsel",
    managerEmail: "general.counsel@example.test",
    groups: ["SG-Legal-Team", "SG-All-Employees"]
  },
  "priya.nair@example.test": {
    id: "usr_106",
    email: "priya.nair@example.test",
    displayName: "Priya Nair",
    department: "Marketing",
    jobTitle: "Brand Marketing Lead",
    managerEmail: "cmo@example.test",
    groups: ["SG-Marketing-Team", "SG-All-Employees"]
  }
};

export function getSamlUserByEmail(email?: string): SamlUser {
  const normalized = (email || "").trim().toLowerCase();
  if (!normalized) {
    return {
      id: "usr_unknown",
      email: "unknown@example.test",
      displayName: "Guest User",
      department: "Unassigned",
      jobTitle: "Employee",
      managerEmail: "it-servicedesk@example.test",
      groups: ["SG-All-Employees"]
    };
  }
  return (
    MOCK_SAML_USERS[normalized] || {
      id: "usr_default",
      email: normalized,
      displayName: normalized.split("@")[0].replace(".", " "),
      department: "General",
      jobTitle: "Employee",
      managerEmail: "it-servicedesk@example.test",
      groups: ["SG-All-Employees"]
    }
  );
}

export function resolveSubmittedSessionIdentity(params: {
  explicitEmail?: string;
  formEmail?: string;
  transcriptEmail?: string;
  existingEmail?: string;
  transcript?: string;
}): {
  submittedEmail: string;
  samlUser: SamlUser | null;
  isFormAbandoned: boolean;
  visitorName: string;
  visitorEmail: string;
  department: string;
} {
  const clean = (v?: string) => {
    const s = (v || "").trim();
    return s && s !== "N/A" && s !== "Not Submitted" ? s : "";
  };
  const submittedEmail =
    clean(params.explicitEmail) ||
    clean(params.formEmail) ||
    clean(params.transcriptEmail) ||
    clean(params.existingEmail);

  const samlUser = submittedEmail ? getSamlUserByEmail(submittedEmail) : null;
  const transcript = params.transcript || "";
  const isCancelled = transcript.includes("Visitor has cancelled the form");
  const isFormAbandoned = !submittedEmail;

  const visitorName = samlUser
    ? samlUser.displayName
    : isCancelled
    ? "Visitor (Form Cancelled)"
    : "Visitor (Form Not Submitted)";

  return {
    submittedEmail,
    samlUser,
    isFormAbandoned,
    visitorName,
    visitorEmail: submittedEmail || "Not Submitted",
    department: samlUser ? samlUser.department : "N/A"
  };
}

