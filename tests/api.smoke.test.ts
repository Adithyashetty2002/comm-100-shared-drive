import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { buildDynamicResolutionGuidance, evaluateAccess, isResolvedInChatChoice } from "../src/data/drivesAndAcls.js";
import { createCase, getCase, updateCaseStatus } from "../src/data/caseStore.js";
import { getSamlUserByEmail, resolveSubmittedSessionIdentity } from "../src/data/samlUsers.js";
import { initEventsDb, insertEventRow, isEventsDbReady, logEvent } from "../src/db/eventsDb.js";
import { requireEnvBool, requireEnvInt, requireEnvValue } from "../src/db/env.js";
import { requireDbReady } from "../src/db/postgres.js";

describe("Comm100 Webhook Endpoints Smoke Tests", () => {
  test("Diagnose returns CONFIRMED_ACCESS for Finance Team member on /Reports", () => {
    const diag = evaluateAccess("alex.turner@example.test", ["SG-Finance-Team"], "Finance Share", "/Reports", "read");
    assert.equal(diag.result, "CONFIRMED_ACCESS");
    assert.ok(diag.explanation.length > 0);
  });

  test("Diagnose returns CONFIRMED_DENIAL when lacking permissions", () => {
    const diag = evaluateAccess("jordan.lee@example.test", ["SG-Finance-Viewers"], "Finance Share", "/Invoices", "write");
    assert.equal(diag.result, "CONFIRMED_DENIAL");
    assert.ok(diag.explanation.includes("restricted") || diag.explanation.includes("no matching"));
  });

  test("Diagnose handles O: drive unconfirmed platform caveat", () => {
    const diag = evaluateAccess("alex.turner@example.test", ["SG-Finance-Team"], "O: Drive (Network File Share)", "Folder1", "read");
    assert.equal(diag.result, "INCONCLUSIVE");
    assert.ok(diag.explanation.includes("UNCONFIRMED"));
  });

  test("Case creation generates DRV- ticket and retrieves it", () => {
    const record = createCase({
      drive: "Finance Share",
      folder: "/Reports",
      symptom: "Access Denied",
      operation: "write",
      description: "Permission error 0x80070005"
    });

    assert.ok(record.id.startsWith("DRV-"));
    assert.equal(record.status, "OPEN");

    const fetched = getCase(record.id);
    assert.ok(fetched);
    assert.equal(fetched?.id, record.id);

    const updated = updateCaseStatus(record.id, "RESOLVED", "Granted read permission", "IT Agent");
    assert.equal(updated?.status, "RESOLVED");
  });

  test("SAML directory returns user and role context", () => {
    const user = getSamlUserByEmail("alex.turner@example.test");
    assert.equal(user.displayName, "Alex Turner");
    assert.equal(user.department, "Finance");
    assert.ok(user.groups.includes("SG-Finance-Team"));
  });

  test("HR SAML user returns HR department and role context", () => {
    const user = getSamlUserByEmail("taylor.swift@example.test");
    assert.equal(user.displayName, "Taylor Swift");
    assert.equal(user.department, "Human Resources");
    assert.ok(user.groups.includes("SG-HR-Team"));
  });

  test("Engineering SAML user and ACL evaluation work for Engineering Vault", () => {
    const user = getSamlUserByEmail("maya.patel@example.test");
    assert.equal(user.displayName, "Maya Patel");
    assert.equal(user.department, "Engineering");
    const diag = evaluateAccess(user.email, user.groups, "Engineering Vault (SharePoint)", "/Architecture", "Read (View files)");
    assert.equal(diag.result, "CONFIRMED_ACCESS");
    assert.ok(diag.explanation.includes("maya.patel@example.test"));
  });

  test("Closed case rejects further status transitions", () => {
    const record = createCase({
      drive: "Legal & Compliance (Box Enterprise)",
      folder: "/Contracts",
      symptom: "Folder Not Visible",
      operation: "Read (View files)",
      description: "Cannot see /Contracts"
    });
    const closed = updateCaseStatus(record.id, "CLOSED", "Done", "IT Agent");
    assert.equal(closed?.status, "CLOSED");
    assert.throws(() => updateCaseStatus(record.id, "IN_PROGRESS", "Reopen", "IT Agent"));
    assert.throws(() => updateCaseStatus(record.id, "RESOLVED", "Resolve again", "IT Agent"));
  });

  test("Dynamic resolution guidance enables self-service deflection for CONFIRMED_ACCESS", () => {
    const diag = evaluateAccess("alex.turner@example.test", ["SG-Finance-Team"], "Finance Share (M365)", "/Reports", "read");
    const guidance = buildDynamicResolutionGuidance("Finance Share (M365)", "/Reports", diag, "sarah.connor@example.test");
    assert.equal(guidance.can_self_resolve, true);
    assert.equal(guidance.recommended_action, "SELF_RESOLVE");
    assert.ok(guidance.remediation_steps.length >= 2);
    assert.ok(guidance.primary_option.includes("Resolved"));
  });

  test("isResolvedInChatChoice distinguishes resolved vs not-resolved option clicks", () => {
    assert.equal(isResolvedInChatChoice("Issue Resolved (No Ticket Needed)"), true);
    assert.equal(isResolvedInChatChoice("Not Resolved - Raise Ticket"), false);
    assert.equal(isResolvedInChatChoice("Confirm & Submit"), false);
    assert.equal(isResolvedInChatChoice("", true), true);
  });

  test("Missing or unknown email does not fall back to alex.turner or Finance Team", () => {
    const missingUser = getSamlUserByEmail("");
    assert.equal(missingUser.email, "unknown@example.test");
    assert.ok(!missingUser.groups.includes("SG-Finance-Team"));

    const unknownUser = getSamlUserByEmail("someone.new@example.test");
    assert.equal(unknownUser.email, "someone.new@example.test");
    assert.ok(!unknownUser.groups.includes("SG-Finance-Team"));
  });

  test("Cancelled or un-submitted chats ignore stale Comm100 visitor cookies", () => {
    const cancelled = resolveSubmittedSessionIdentity({
      transcript: "Hello!⊙Visitor has cancelled the form.⊙The chat is ended."
    });
    assert.equal(cancelled.isFormAbandoned, true);
    assert.equal(cancelled.samlUser, null);
    assert.equal(cancelled.visitorEmail, "Not Submitted");
    assert.equal(cancelled.visitorName, "Visitor (Form Cancelled)");
    assert.equal(cancelled.department, "N/A");

    const submitted = resolveSubmittedSessionIdentity({
      transcriptEmail: "taylor.swift@example.test",
      transcript: "Requester: taylor.swift@example.test"
    });
    assert.equal(submitted.isFormAbandoned, false);
    assert.equal(submitted.visitorName, "Taylor Swift");
    assert.equal(submitted.department, "Human Resources");
  });

  test("eventsDb safely no-ops without throwing when disabled in test mode", async () => {
    const ready = await initEventsDb();
    assert.equal(ready, false);
    assert.equal(isEventsDbReady(), false);
    assert.doesNotThrow(() => logEvent({ eventType: "access_eval", verdict: "CONFIRMED_ACCESS", latencyMs: 1.5 }));
    const rowId = await insertEventRow({ eventType: "access_eval", verdict: "CONFIRMED_ACCESS" });
    assert.equal(rowId, null);
  });

  test("Strict env helpers and requireDbReady fail fast on missing/uninitialized state", () => {
    assert.throws(() => requireEnvValue("MISSING_REQUIRED_TEST_VAR_XYZ"), /Missing required environment variable/);
    assert.ok(requireEnvValue("BACKEND_TARGET_URL").startsWith("http"));
    assert.ok(requireEnvInt("HARNESS_SLOW_MO_MS") >= 0);
    assert.equal(typeof requireEnvBool("HARNESS_HEADED"), "boolean");
    assert.throws(() => requireDbReady(), /PostgreSQL is not initialized/);
  });
});
