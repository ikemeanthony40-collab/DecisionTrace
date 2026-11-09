
import dotenv from "dotenv";
import { resolve, dirname } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";

// Load ONLY the separate test-database configuration.
dotenv.config({
  path: resolve(process.cwd(), "../../.env.test"),
  override: true,
});

// Import the database connection only after loading .env.test.
const { pool } = await import("./postgres.js");

async function seedDemo(): Promise<void> {
  const databaseResult = await pool.query(
    "SELECT current_database() AS database_name"
  );

  const databaseName = databaseResult.rows[0].database_name;

  if (databaseName !== "decisiontrace_test") {
    throw new Error(
      `Safety check failed. Expected decisiontrace_test, connected to ${databaseName}.`
    );
  }

  console.log("Safety check passed: decisiontrace_test.");

  const policyKey = "executionverifier-greenleaf-demo";

  const existingPolicy = await pool.query(
    "SELECT id FROM policies WHERE policy_key = $1",
    [policyKey]
  );

  if (existingPolicy.rows.length > 0) {
    throw new Error(
      "Demonstration policy already exists. No records were changed."
    );
  }

  const adminUsername = "demo_admin";
  const reviewerUsername = "demo_reviewer";

  const existingUsers = await pool.query(
    "SELECT username FROM users WHERE username = ANY($1::text[])",
    [[adminUsername, reviewerUsername]]
  );

  if (existingUsers.rows.length > 0) {
    throw new Error(
      "A demonstration account already exists. No records were changed."
    );
  }

  const adminPassword = randomBytes(24).toString("base64url");
  const reviewerPassword = randomBytes(24).toString("base64url");

  const adminId = randomUUID();
  const reviewerId = randomUUID();
  const policyId = randomUUID();

  const policyText = [
    "Applicants must be at least 18 years old.",
    "The applicant's organisation must be registered.",
    "The maximum funding request is 50,000 currency units.",
    "Applications must have a submission date on or after 1 January 2025.",
    "Every application must include a project description.",
    "Every application must include an impact statement.",
  ].join("\n");

  const rules = [
    {
      logicalId: "demo-applicant-age",
      name: "Applicant must be at least 18",
      type: "numeric-threshold",
      field: "applicant_age",
      operator: ">=",
      threshold: 18,
      evidence: "Applicants must be at least 18 years old.",
    },
    {
      logicalId: "demo-organisation-registered",
      name: "Organisation registration is required",
      type: "required-field",
      field: "organisation_registered",
      operator: "=",
      threshold: "Yes",
      evidence: "The applicant's organisation must be registered.",
    },
    {
      logicalId: "demo-funding-limit",
      name: "Funding request must not exceed 50,000",
      type: "numeric-threshold",
      field: "funding_amount_requested",
      operator: "<=",
      threshold: 50000,
      evidence: "The maximum funding request is 50,000 currency units.",
    },
    {
      logicalId: "demo-submission-date",
      name: "Submission date must be on or after 2025-01-01",
      type: "date-condition",
      field: "submission_date",
      operator: ">=",
      threshold: "2025-01-01",
      evidence: "Applications must have a submission date on or after 1 January 2025.",
    },
    {
      logicalId: "demo-project-description",
      name: "Project description is required",
      type: "required-field",
      field: "project_description",
      operator: "required",
      threshold: null,
      evidence: "Every application must include a project description.",
    },
    {
      logicalId: "demo-impact-statement",
      name: "Impact statement is required",
      type: "required-field",
      field: "impact_statement",
      operator: "required",
      threshold: null,
      evidence: "Every application must include an impact statement.",
    },
  ] as const;

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(
      `INSERT INTO users (id, username, password_hash, role)
       VALUES ($1, $2, $3, 'administrator'),
              ($4, $5, $6, 'reviewer')`,
      [
        adminId,
        adminUsername,
        await bcrypt.hash(adminPassword, 12),
        reviewerId,
        reviewerUsername,
        await bcrypt.hash(reviewerPassword, 12),
      ]
    );

    await client.query(
      `INSERT INTO policies
       (id, policy_key, version, title, policy_text, status, created_by)
       VALUES ($1, $2, 1, $3, $4, 'active', $5)`,
      [
        policyId,
        policyKey,
        "Greenleaf Community Innovation Fund — Demonstration",
        policyText,
        adminId,
      ]
    );

    for (const rule of rules) {
      if (!policyText.includes(rule.evidence)) {
        throw new Error(
          `Evidence does not match policy text: ${rule.name}`
        );
      }

      await client.query(
        `INSERT INTO policy_rules
         (id, logical_rule_id, version, policy_version_id, name,
          rule_type, target_field, operator, threshold_json,
          evidence_passage, status, created_by)
         VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9, 'validated', $10)`,
        [
          randomUUID(),
          rule.logicalId,
          policyId,
          rule.name,
          rule.type,
          rule.field,
          rule.operator,
          rule.threshold === null
            ? null
            : JSON.stringify(rule.threshold),
          rule.evidence,
          adminId,
        ]
      );
    }

    await client.query(
      `INSERT INTO audit_events
       (id, event_type, actor_id, summary, details_json)
       VALUES ($1, 'policy-ingested', $2, $3, $4)`,
      [
        randomUUID(),
        adminId,
        "ExecutionVerifier demonstration policy created",
        JSON.stringify({
          policyId,
          policyKey,
          rulesCreated: rules.length,
          environment: "decisiontrace_test",
        }),
      ]
    );

    const credentialsPath = resolve(
      process.cwd(),
      "../../ui-backup-20261106/demo-credentials.txt"
    );

    await mkdir(dirname(credentialsPath), { recursive: true });

    await writeFile(
      credentialsPath,
      [
        "EXECUTIONVERIFIER DEMONSTRATION ACCOUNTS",
        "",
        "Database: decisiontrace_test",
        "",
        `Administrator username: ${adminUsername}`,
        `Administrator password: ${adminPassword}`,
        "",
        `Reviewer username: ${reviewerUsername}`,
        `Reviewer password: ${reviewerPassword}`,
        "",
        "Keep this file private. Do not commit or share it.",
        "",
      ].join("\n"),
      { encoding: "utf8", flag: "wx" }
    );

    await client.query("COMMIT");

    console.log("Demonstration setup completed successfully.");
    console.log("Database:", databaseName);
    console.log("Policy:", policyKey);
    console.log("Validated rules:", rules.length);
    console.log("Administrator:", adminUsername);
    console.log("Reviewer:", reviewerUsername);
    console.log("Credentials saved privately to ui-backup-20261106.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

seedDemo()
  .catch((error) => {
    console.error("Demonstration setup failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
