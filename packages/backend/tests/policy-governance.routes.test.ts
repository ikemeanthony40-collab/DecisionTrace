
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import { app } from "../src/app.js";
import { pool } from "../src/db/postgres.js";

const JWT_SECRET =
  "decisiontrace-test-secret-only-32-characters-minimum";

const ADMIN_ID = "governance-admin-test";
const REVIEWER_ID = "governance-reviewer-test";
const POLICY_ID = "7f3a9c21-6d84-4b52-9e17-2a6c5f8d1034";
const RULE_ID = "governance-rule-test";

const EVIDENCE = "Applicants must provide valid identification.";

function token(
  userId: string,
  username: string,
  role: "administrator" | "reviewer"
) {
  return jwt.sign(
    { username, role },
    JWT_SECRET,
    {
      subject: userId,
      expiresIn: "1h",
      algorithm: "HS256",
    }
  );
}

const adminToken = token(
  ADMIN_ID,
  "governance-admin",
  "administrator"
);

const reviewerToken = token(
  REVIEWER_ID,
  "governance-reviewer",
  "reviewer"
);

async function seedGovernanceData(
  policyStatus = "active",
  ruleStatus = "extracted",
  evidencePassage = EVIDENCE
) {
  await pool.query(
    `INSERT INTO users (id, username, password_hash, role)
     VALUES
       ($1, $2, $3, $4),
       ($5, $6, $7, $8)`,
    [
      ADMIN_ID,
      "governance-admin",
      "test-hash",
      "administrator",
      REVIEWER_ID,
      "governance-reviewer",
      "test-hash",
      "reviewer",
    ]
  );

  await pool.query(
    `INSERT INTO policies (
       id, policy_key, version, title, policy_text, status, created_by
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      POLICY_ID,
      "governance-test-policy",
      1,
      "Governance Test Policy",
      `Policy requirements. ${EVIDENCE} Additional policy text.`,
      policyStatus,
      ADMIN_ID,
    ]
  );

  await pool.query(
    `INSERT INTO policy_rules (
       id, logical_rule_id, version, policy_version_id,
       name, rule_type, target_field, operator, threshold_json,
       evidence_passage, status, predecessor_id, created_at, updated_at
     )
     VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9,
       $10, $11, $12, $13, $14
     )`,
    [
      RULE_ID,
      "governance-logical-rule",
      1,
      POLICY_ID,
      "Valid identification required",
      "required-field",
      "applicant_name",
      "required",
      null,
      evidencePassage,
      ruleStatus,
      null,
      new Date().toISOString(),
      new Date().toISOString(),
    ]
  );
}

describe("Policy governance API", () => {
  beforeAll(async () => {
    const result = await pool.query(
      "SELECT current_database() AS database_name"
    );

    if (result.rows[0]?.database_name !== "decisiontrace_test") {
      throw new Error(
        "Safety check failed: governance tests may only run against decisiontrace_test."
      );
    }
  });

  beforeEach(async () => {
    await pool.query(`
      TRUNCATE TABLE
        audit_events,
        review_actions,
        rule_results,
        decision_rule_snapshots,
        decisions,
        cases,
        policy_rules,
        policies,
        users
      CASCADE
    `);

    await seedGovernanceData();
  });

  afterAll(async () => {
    await pool.end();
  });

  it("rejects unauthenticated validation requests", async () => {
    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/validate`)
      .send({ reason: "Evidence checked." });

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("Authentication required.");
  });

  it("rejects reviewer validation and rejection requests", async () => {
    const validation = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/validate`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({});

    const rejection = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${reviewerToken}`)
      .send({ reason: "This rule is not supported by evidence." });

    expect(validation.status).toBe(403);
    expect(rejection.status).toBe(403);
  });

  it("validates an extracted rule and persists reviewer accountability and audit event", async () => {
    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/validate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Evidence checked against the policy." });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("validated");
    expect(response.body.ruleId).toBe(RULE_ID);

    const saved = await pool.query(
      `SELECT status, validated_by, validated_at, validation_reason
       FROM policy_rules WHERE id = $1`,
      [RULE_ID]
    );

    expect(saved.rows[0].status).toBe("validated");
    expect(saved.rows[0].validated_by).toBe(ADMIN_ID);
    expect(saved.rows[0].validated_at).toBeTruthy();
    expect(saved.rows[0].validation_reason).toBe(
      "Evidence checked against the policy."
    );

    const audit = await pool.query(
      `SELECT event_type, actor_id, details_json
       FROM audit_events WHERE event_type = 'rule-validated'`
    );

    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].actor_id).toBe(ADMIN_ID);

    const details = JSON.parse(audit.rows[0].details_json);
    expect(details.policyId).toBe(POLICY_ID);
    expect(details.ruleId).toBe(RULE_ID);
    expect(details.evidencePassage).toBe(EVIDENCE);
    expect(details.validationReason).toBe(
      "Evidence checked against the policy."
    );
  });

  it("rejects validation when evidence does not match the policy text verbatim", async () => {
    await pool.query(
      `UPDATE policy_rules
       SET evidence_passage = $1 WHERE id = $2`,
      ["This passage does not appear in the policy.", RULE_ID]
    );

    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/validate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});

    expect(response.status).toBe(400);

    const saved = await pool.query(
      "SELECT status FROM policy_rules WHERE id = $1",
      [RULE_ID]
    );

    expect(saved.rows[0].status).toBe("extracted");
  });

  it("rejects validation of a rule that has already been reviewed", async () => {
    await pool.query(
      `UPDATE policy_rules SET status = 'validated' WHERE id = $1`,
      [RULE_ID]
    );

    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/validate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});

    expect(response.status).toBe(409);
  });

  it("rejects validation and rejection for inactive policies", async () => {
    await pool.query(
      `UPDATE policies SET status = 'retired' WHERE id = $1`,
      [POLICY_ID]
    );

    const validation = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/validate`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});

    const rejection = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "This rule is not supported by the policy." });

    expect(validation.status).toBe(409);
    expect(rejection.status).toBe(409);
  });

  it("rejects missing, short, and overlong rejection reasons", async () => {
    const missing = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({});

    const short = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "Too short" });

    const overlong = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "x".repeat(2001) });

    expect(missing.status).toBe(400);
    expect(short.status).toBe(400);
    expect(overlong.status).toBe(400);

    const saved = await pool.query(
      "SELECT status FROM policy_rules WHERE id = $1",
      [RULE_ID]
    );

    expect(saved.rows[0].status).toBe("extracted");
  });

  it("rejects an extracted rule and persists accountability and audit event", async () => {
    const reason =
      "The extracted requirement is not supported by the governing policy.";

    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("rejected");
    expect(response.body.ruleId).toBe(RULE_ID);

    const saved = await pool.query(
      `SELECT status, rejected_by, rejected_at, rejection_reason,
              validated_by, validated_at, validation_reason
       FROM policy_rules WHERE id = $1`,
      [RULE_ID]
    );

    expect(saved.rows[0].status).toBe("rejected");
    expect(saved.rows[0].rejected_by).toBe(ADMIN_ID);
    expect(saved.rows[0].rejected_at).toBeTruthy();
    expect(saved.rows[0].rejection_reason).toBe(reason);
    expect(saved.rows[0].validated_by).toBeNull();
    expect(saved.rows[0].validated_at).toBeNull();
    expect(saved.rows[0].validation_reason).toBeNull();

    const audit = await pool.query(
      `SELECT event_type, actor_id, details_json
       FROM audit_events WHERE event_type = 'rule-rejected'`
    );

    expect(audit.rows).toHaveLength(1);
    expect(audit.rows[0].actor_id).toBe(ADMIN_ID);

    const details = JSON.parse(audit.rows[0].details_json);
    expect(details.policyId).toBe(POLICY_ID);
    expect(details.ruleId).toBe(RULE_ID);
    expect(details.reason).toBe(reason);
  });

  it("does not allow a second review of a rejected rule", async () => {
    await pool.query(
      `UPDATE policy_rules
       SET status = 'rejected',
           rejected_by = $1,
           rejected_at = $2,
           rejection_reason = $3
       WHERE id = $4`,
      [
        ADMIN_ID,
        new Date().toISOString(),
        "Previously reviewed and rejected.",
        RULE_ID,
      ]
    );

    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "A second rejection should not be allowed." });

    expect(response.status).toBe(409);
  });

  it("returns not found for a rule belonging to another policy or a missing rule", async () => {
    const response = await request(app)
      .post(`/api/policies/${POLICY_ID}/rules/missing-governance-rule/reject`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reason: "This rule does not exist in this policy." });

    expect(response.status).toBe(404);
  });
it("rejects a rule, submits an application, and preserves the escalation in decision inspection", async () => {
  // 1. Administrator rejects the extracted rule.
  const rejection = await request(app)
    .post(`/api/policies/${POLICY_ID}/rules/${RULE_ID}/reject`)
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      reason: "The evidence is insufficient to support automated evaluation.",
    });

  expect(rejection.status).toBe(200);

  // 2. Applicant submits a validly shaped application under that policy.
  const submission = await request(app)
    .post("/api/decisions")
    .set("Authorization", `Bearer ${adminToken}`)
    .send({
      policyId: POLICY_ID,
      applicantData: {
        organisation_registered: "No",
      },
    });

  expect(submission.status).toBe(201);
  expect(submission.body.decision.recommendation).toBe("ESCALATED");
  expect(submission.body.decision.escalationReasons).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Rejected policy rule requires administrator resolution"),
    ]),
  );

  const decisionId = submission.body.decision.id;
  expect(decisionId).toBeTruthy();

  // 3. Retrieve the persisted decision through the inspection endpoint.
  const inspection = await request(app)
    .get(`/api/decisions/${decisionId}`)
    .set("Authorization", `Bearer ${adminToken}`);

  expect(inspection.status).toBe(200);
  expect(inspection.body.decision.recommendation).toBe("ESCALATED");

  const rejectedSnapshot = inspection.body.ruleSnapshots.find(
    (snapshot: { source_rule_id: string }) =>
      snapshot.source_rule_id === RULE_ID,
  );

  expect(rejectedSnapshot).toBeDefined();
  expect(rejectedSnapshot.rule_status).toBe("rejected");

  const rejectedResult = inspection.body.ruleResults.find(
    (result: { snapshot_id: string }) =>
      result.snapshot_id === rejectedSnapshot.id,
  );

  expect(rejectedResult).toBeDefined();
  expect(rejectedResult.result).toBe("MISSING_INFO");

  // 4. Confirm both governance and submission audit events were persisted.
  const audit = await pool.query(
    `SELECT event_type
     FROM audit_events
     WHERE event_type IN ('rule-rejected', 'case-submitted')
     ORDER BY event_type`,
  );

  expect(audit.rows.map((row: { event_type: string }) => row.event_type))
    .toEqual(expect.arrayContaining(["rule-rejected", "case-submitted"]));
});
});
