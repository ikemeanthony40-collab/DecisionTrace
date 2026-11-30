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