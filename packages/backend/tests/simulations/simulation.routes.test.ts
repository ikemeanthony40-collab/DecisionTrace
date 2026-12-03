import express from "express";
import request from "supertest";
import jwt from "jsonwebtoken";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  list: vi.fn(),
  get: vi.fn(),
  members: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { query: vi.fn() },
}));

vi.mock("../../src/simulations/simulation.repository.js", () => ({
  createSimulationRun: mocks.create,
}));

vi.mock("../../src/simulations/simulation.read.repository.js", () => ({
  listSimulationRuns: mocks.list,
  getSimulationRun: mocks.get,
  listSimulationRunMembers: mocks.members,
  listSimulationRunAudit: mocks.audit,
}));

import * as routeExports from "../../src/simulations/simulation.routes.js";

const routeModule = routeExports as unknown as Record<string, unknown>;
const router =
  routeModule.simulationRouter ??
  routeModule.default ??
  routeModule.router;

if (!router) {
  throw new Error(
    "Could not locate the simulation router export. Check simulation.routes.ts."
  );
}

const app = express();
app.use(express.json());
app.use("/api/simulations", router as express.Router);
app.use(
  (
    error: unknown,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    res.status(500).json({
      error: error instanceof Error ? error.message : "Test server error",
    });
  }
);

const JWT_SECRET =
  "decisiontrace-test-secret-only-32-characters-minimum";

function token(role: "administrator" | "reviewer" = "administrator") {
  return jwt.sign(
    { username: `${role}-test`, role },
    JWT_SECRET,
    {
      subject: `${role}-user-id`,
      expiresIn: "1h",
      algorithm: "HS256",
    }
  );
}

function authenticated(role: "administrator" | "reviewer" = "administrator") {
  return { Authorization: `Bearer ${token(role)}` };
}

const validRule = {
  id: "rule-1",
  logical_rule_id: "income-minimum",
  version: 1,
  name: "Minimum income",
  rule_type: "numeric-threshold",
  target_field: "monthly_income",
  operator: "greater-than-or-equal",
  threshold_json: "50000",
  evidence_passage: "Applicants must have a minimum monthly income.",
  status: "validated",
};

const validBody = {
  sourceCaseIds: ["case-1", "case-2"],
  cohortDefinition: { source: "historical-applications" },
  candidatePolicy: {
    policyVersionId: "candidate-version-1",
    rules: [validRule],
  },
};

describe("simulation administrator routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.create.mockResolvedValue({
      created: true,
      run: { id: "run-1", status: "QUEUED" },
    });

    mocks.list.mockResolvedValue([
      { id: "run-1", status: "QUEUED" },
    ]);

    mocks.get.mockResolvedValue({
      id: "run-1",
      status: "QUEUED",
    });

    mocks.members.mockResolvedValue([
      { id: "member-1", status: "PENDING" },
    ]);

    mocks.audit.mockResolvedValue([
      { id: "event-1", event_type: "RUN_CREATED" },
    ]);
  });

  it("rejects requests without authentication", async () => {
    const response = await request(app).get("/api/simulations");

    expect(response.status).toBe(401);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("rejects reviewer access", async () => {
    const response = await request(app)
      .get("/api/simulations")
      .set(authenticated("reviewer"));

    expect(response.status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("rejects invalid authentication tokens", async () => {
    const response = await request(app)
      .get("/api/simulations")
      .set("Authorization", "Bearer invalid-token");

    expect(response.status).toBe(401);
  });

  it("requires an idempotency key when creating a run", async () => {
    const response = await request(app)
      .post("/api/simulations")
      .set(authenticated())
      .send(validBody);

    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate source case IDs", async () => {
    const response = await request(app)
      .post("/api/simulations")
      .set(authenticated())
      .set("Idempotency-Key", "duplicate-cases")
      .send({
        ...validBody,
        sourceCaseIds: ["case-1", "case-1"],
      });

    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects duplicate candidate rule IDs", async () => {
    const response = await request(app)
      .post("/api/simulations")
      .set(authenticated())
      .set("Idempotency-Key", "duplicate-rules")
      .send({
        ...validBody,
        candidatePolicy: {
          ...validBody.candidatePolicy,
          rules: [
            validRule,
            { ...validRule, logical_rule_id: "another-rule" },
          ],
        },
      });

    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("creates a run for an administrator", async () => {
    const response = await request(app)
      .post("/api/simulations")
      .set(authenticated())
      .set("Idempotency-Key", "create-run-001")
      .send(validBody);

    expect(response.status).toBe(202);
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        createdBy: "administrator-user-id",
        requestKey: "create-run-001",
        sourceCaseIds: validBody.sourceCaseIds,
        cohortDefinition: validBody.cohortDefinition,
        candidatePolicy: validBody.candidatePolicy,
      })
    );
  });

  it("returns 200 for an idempotent existing run", async () => {
    mocks.create.mockResolvedValue({
      created: false,
      run: { id: "run-1", status: "QUEUED" },
    });

    const response = await request(app)
      .post("/api/simulations")
      .set(authenticated())
      .set("Idempotency-Key", "existing-run-001")
      .send(validBody);

    expect(response.status).toBe(200);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("allows rejected rules to pass route schema validation", async () => {
    const response = await request(app)
      .post("/api/simulations")
      .set(authenticated())
      .set("Idempotency-Key", "rejected-rule-001")
      .send({
        ...validBody,
        candidatePolicy: {
          ...validBody.candidatePolicy,
          rules: [{ ...validRule, status: "rejected" }],
        },
      });

    expect(response.status).toBe(202);
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it("lists simulation runs", async () => {
    const response = await request(app)
      .get("/api/simulations")
      .set(authenticated());

    expect(response.status).toBe(200);
    expect(response.body.runs).toHaveLength(1);
    expect(mocks.list).toHaveBeenCalledTimes(1);
  });

  it("returns simulation run details", async () => {
    const response = await request(app)
      .get("/api/simulations/run-1")
      .set(authenticated());

    expect(response.status).toBe(200);
    expect(response.body.run.id).toBe("run-1");
    expect(mocks.get).toHaveBeenCalledWith("run-1");
  });

  it("returns 404 when a simulation run does not exist", async () => {
    mocks.get.mockResolvedValue(null);

    const response = await request(app)
      .get("/api/simulations/missing-run")
      .set(authenticated());

    expect(response.status).toBe(404);
  });

  it("returns simulation run members", async () => {
    const response = await request(app)
      .get("/api/simulations/run-1/members")
      .set(authenticated());

    expect(response.status).toBe(200);
    expect(response.body.runId).toBe("run-1");
    expect(response.body.members).toHaveLength(1);
    expect(mocks.members).toHaveBeenCalledWith("run-1");
  });

  it("does not return members for a missing run", async () => {
    mocks.get.mockResolvedValue(null);

    const response = await request(app)
      .get("/api/simulations/missing-run/members")
      .set(authenticated());

    expect(response.status).toBe(404);
    expect(mocks.members).not.toHaveBeenCalled();
  });

  it("returns simulation run audit events", async () => {
    const response = await request(app)
      .get("/api/simulations/run-1/audit")
      .set(authenticated());

    expect(response.status).toBe(200);
    expect(response.body.runId).toBe("run-1");
    expect(response.body.events).toHaveLength(1);
    expect(mocks.audit).toHaveBeenCalledWith("run-1");
  });

  it("does not return audit events for a missing run", async () => {
    mocks.get.mockResolvedValue(null);

    const response = await request(app)
      .get("/api/simulations/missing-run/audit")
      .set(authenticated());

    expect(response.status).toBe(404);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it("forwards repository errors to Express error handling", async () => {
    mocks.list.mockRejectedValue(new Error("repository failure"));

    const response = await request(app)
      .get("/api/simulations")
      .set(authenticated());

    expect(response.status).toBe(500);
    expect(response.body.error).toBe("repository failure");
  });
});

// =============================================================================
// POST /test-rule — independent judge evaluation
//
// Reuses the existing app, supertest helpers, JWT helpers, and mock setup
// declared above. Adds no new imports or duplicate infrastructure.
//
// Operators verified against evaluateDecision implementation:
//   required-field        → "required" | "exists" | "=" | "!="
//   numeric-threshold     → ">=" | "<=" | ">" | "<"
//   date-condition        → ">=" | "<=" | ">" | "<"
// =============================================================================

describe("POST /test-rule — independent judge evaluation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ---------------------------------------------------------------------------
  // Access control
  // ---------------------------------------------------------------------------

  it("rejects unauthenticated requests", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .send({
        applicantData: { score: 80 },
        rules: [
          {
            id: "r1",
            name: "Score",
            rule_type: "numeric-threshold",
            target_field: "score",
            operator: ">=",
            threshold_json: "75",
          },
        ],
      });

    expect(response.status).toBe(401);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("rejects reviewer access", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated("reviewer"))
      .send({
        applicantData: { score: 80 },
        rules: [
          {
            id: "r1",
            name: "Score",
            rule_type: "numeric-threshold",
            target_field: "score",
            operator: ">=",
            threshold_json: "75",
          },
        ],
      });

    expect(response.status).toBe(403);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  // ---------------------------------------------------------------------------
  // Numeric-threshold PASS
  // ---------------------------------------------------------------------------

  it("returns APPROVED with PASS when a numeric-threshold rule passes", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { monthly_income: 60000 },
        rules: [
          {
            id: "income-rule",
            name: "Minimum monthly income",
            rule_type: "numeric-threshold",
            target_field: "monthly_income",
            operator: ">=",
            threshold_json: "50000",
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.recommendation).toBe("APPROVED");
    expect(response.body.escalationReasons).toHaveLength(0);
    expect(response.body.ruleResults).toHaveLength(1);
    expect(response.body.ruleResults[0].ruleId).toBe("income-rule");
    expect(response.body.ruleResults[0].ruleName).toBe("Minimum monthly income");
    expect(response.body.ruleResults[0].status).toBe("PASS");
    expect(response.body.ruleResults[0].observedValue).toBe(60000);
    expect(response.body.ruleResults[0].explanation).toMatch(/60000/);
  });

  // ---------------------------------------------------------------------------
  // Numeric-threshold FAIL
  // ---------------------------------------------------------------------------

  it("returns DENIED with FAIL when a numeric-threshold rule fails", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { monthly_income: 30000 },
        rules: [
          {
            id: "income-rule",
            name: "Minimum monthly income",
            rule_type: "numeric-threshold",
            target_field: "monthly_income",
            operator: ">=",
            threshold_json: "50000",
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.recommendation).toBe("DENIED");
    expect(response.body.ruleResults[0].status).toBe("FAIL");
    expect(response.body.ruleResults[0].observedValue).toBe(30000);
    expect(response.body.ruleResults[0].explanation).toMatch(/30000/);
  });

  // ---------------------------------------------------------------------------
  // Missing applicant field → MISSING_INFO + ESCALATED
  // ---------------------------------------------------------------------------

  it("returns ESCALATED with MISSING_INFO when a required field is absent", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { other_field: "present" },
        rules: [
          {
            id: "proof-rule",
            name: "Proof of identity",
            rule_type: "required-field",
            target_field: "identity_document",
            operator: "required",
            threshold_json: null,
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.recommendation).toBe("ESCALATED");
    expect(response.body.ruleResults[0].status).toBe("MISSING_INFO");
    expect(response.body.ruleResults[0].ruleId).toBe("proof-rule");
    expect(response.body.escalationReasons.length).toBeGreaterThan(0);
  });

  // ---------------------------------------------------------------------------
  // Required-field present → PASS
  // ---------------------------------------------------------------------------

  it("returns APPROVED when a required-field rule passes with the exists operator", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { identity_document: "passport-123" },
        rules: [
          {
            id: "proof-rule",
            name: "Proof of identity",
            rule_type: "required-field",
            target_field: "identity_document",
            operator: "exists",
            threshold_json: null,
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.recommendation).toBe("APPROVED");
    expect(response.body.ruleResults[0].status).toBe("PASS");
  });

  // ---------------------------------------------------------------------------
  // Multiple rules evaluated together
  // ---------------------------------------------------------------------------

  it("evaluates multiple judge-defined rules in a single request", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: {
          credit_score: 720,
          employment_start: "2020-01-15",
        },
        rules: [
          {
            id: "credit-rule",
            name: "Minimum credit score",
            rule_type: "numeric-threshold",
            target_field: "credit_score",
            operator: ">=",
            threshold_json: "700",
          },
          {
            id: "tenure-rule",
            name: "Employment before 2022",
            rule_type: "date-condition",
            target_field: "employment_start",
            operator: "<",
            threshold_json: JSON.stringify("2022-01-01"),
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.ruleResults).toHaveLength(2);
    expect(response.body.ruleResults[0].ruleId).toBe("credit-rule");
    expect(response.body.ruleResults[0].status).toBe("PASS");
    expect(response.body.ruleResults[1].ruleId).toBe("tenure-rule");
    expect(response.body.ruleResults[1].status).toBe("PASS");
    expect(response.body.recommendation).toBe("APPROVED");
  });

  // ---------------------------------------------------------------------------
  // Novel field not present in the historical demonstration cohort
  // ---------------------------------------------------------------------------

  it("evaluates a field that does not exist in the demonstration cohort", async () => {
    // "carbon_offset_credits" is entirely invented by the judge —
    // no connection to the existing eight demonstration applications.
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { carbon_offset_credits: 150 },
        rules: [
          {
            id: "carbon-rule",
            name: "Minimum carbon offset credits",
            rule_type: "numeric-threshold",
            target_field: "carbon_offset_credits",
            operator: ">",
            threshold_json: "100",
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.recommendation).toBe("APPROVED");
    expect(response.body.ruleResults[0].status).toBe("PASS");
    expect(response.body.ruleResults[0].observedValue).toBe(150);
  });

  // ---------------------------------------------------------------------------
  // Date-condition evaluation
  // ---------------------------------------------------------------------------

  it("evaluates a date-condition rule correctly", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { founded_date: "2018-06-01" },
        rules: [
          {
            id: "age-rule",
            name: "Company founded before 2020",
            rule_type: "date-condition",
            target_field: "founded_date",
            operator: "<",
            threshold_json: JSON.stringify("2020-01-01"),
          },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.recommendation).toBe("APPROVED");
    expect(response.body.ruleResults[0].status).toBe("PASS");
    expect(response.body.ruleResults[0].observedValue).toBe("2018-06-01");
  });

  // ---------------------------------------------------------------------------
  // Unsupported operators → 400 before reaching the evaluator
  // ---------------------------------------------------------------------------

  it("rejects prose-form operator for numeric-threshold with 400", async () => {
    // "greater-than-or-equal" is not supported; only >=, <=, >, <
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { score: 80 },
        rules: [
          {
            id: "r1",
            name: "Score",
            rule_type: "numeric-threshold",
            target_field: "score",
            operator: "greater-than-or-equal",
            threshold_json: "75",
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/invalid/i);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects unsupported operator for date-condition with 400", async () => {
    // "before" is not in the supported set
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { joined: "2021-03-01" },
        rules: [
          {
            id: "r1",
            name: "Joined before cutoff",
            rule_type: "date-condition",
            target_field: "joined",
            operator: "before",
            threshold_json: JSON.stringify("2023-01-01"),
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/invalid/i);
  });

  it("rejects comparison operator on a required-field rule with 400", async () => {
    // ">=" belongs to numeric/date; required-field only allows required, exists, =, !=
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { status: "active" },
        rules: [
          {
            id: "r1",
            name: "Status check",
            rule_type: "required-field",
            target_field: "status",
            operator: ">=",
            threshold_json: null,
          },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/invalid/i);
  });

  // ---------------------------------------------------------------------------
  // Duplicate rule IDs → 400
  // ---------------------------------------------------------------------------

  it("rejects duplicate rule IDs with 400", async () => {
    const rule = {
      id: "same-id",
      name: "Rule A",
      rule_type: "numeric-threshold",
      target_field: "score",
      operator: ">=",
      threshold_json: "50",
    };

    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { score: 80 },
        rules: [rule, { ...rule, name: "Rule B" }],
      });

    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/invalid/i);
  });

  // ---------------------------------------------------------------------------
  // Empty rules array and malformed bodies → 400
  // ---------------------------------------------------------------------------

  it("rejects an empty rules array", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({ applicantData: { x: 1 }, rules: [] });

    expect(response.status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it("rejects a request missing applicantData", async () => {
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        rules: [
          {
            id: "r1",
            name: "Score",
            rule_type: "numeric-threshold",
            target_field: "score",
            operator: ">=",
            threshold_json: "50",
          },
        ],
      });

    expect(response.status).toBe(400);
  });

  // ---------------------------------------------------------------------------
  // Extra unsupported properties → 400 (strict schema)
  // ---------------------------------------------------------------------------

  it("rejects extra fields not part of the rule schema", async () => {
    // The endpoint uses .strict() — unknown keys on a rule object are rejected.
    // "status" and "evidence_passage" are not accepted on this endpoint.
    const response = await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { score: 80 },
        rules: [
          {
            id: "r1",
            name: "Score",
            rule_type: "numeric-threshold",
            target_field: "score",
            operator: ">=",
            threshold_json: "50",
            status: "validated",
            evidence_passage: "some text",
          },
        ],
      });

    expect(response.status).toBe(400);
  });

  // ---------------------------------------------------------------------------
  // Simulation repository mocks are never called
  // ---------------------------------------------------------------------------

  it("does not invoke any simulation repository function", async () => {
    await request(app)
      .post("/api/simulations/test-rule")
      .set(authenticated())
      .send({
        applicantData: { revenue: 200000 },
        rules: [
          {
            id: "rev-rule",
            name: "Revenue threshold",
            rule_type: "numeric-threshold",
            target_field: "revenue",
            operator: ">=",
            threshold_json: "100000",
          },
        ],
      });

    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
    expect(mocks.get).not.toHaveBeenCalled();
    expect(mocks.members).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});