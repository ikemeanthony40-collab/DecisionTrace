import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { connect },
}));

import { failSimulationRun } from "../../src/simulations/simulation.worker-run-fail.js";

const claim = {
  id: "run-1",
  created_by: "admin-1",
  status: "RUNNING" as const,
  execution_attempt: 3,
  lease_owner: "worker-1",
  lease_token: "12",
  lease_expires_at: new Date("2026-11-29T06:00:00.000Z"),
  cohort_count: 3,
  candidate_policy_snapshot_json: { rules: [] },
  candidate_hash: "candidate-hash",
  manifest_hash: "manifest-hash",
  evaluator_version: "decision-evaluator-v1",
  input_schema_version: "1",
};

describe("simulation worker run failure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });
  });

  it("terminalizes a run and records a system failure audit event", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active lease
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // FAILED update
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // audit
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    await expect(
      failSimulationRun(claim, "SIMULATION_CANDIDATE_SNAPSHOT_INVALID", "Invalid frozen candidate snapshot"),
    ).resolves.toBeUndefined();

    expect(query).toHaveBeenCalledTimes(5);
    expect(query.mock.calls[1][0]).toContain("lease_token = $3");
    expect(query.mock.calls[1][0]).toContain("FOR UPDATE");
    expect(query.mock.calls[2][0]).toContain("status = 'FAILED'");
    expect(query.mock.calls[2][0]).toContain("completed_at = clock_timestamp()");
    expect(query.mock.calls[2][0]).toContain("lease_owner = NULL");
    expect(query.mock.calls[2][1]).toEqual([
      "run-1", "worker-1", "12", 3,
      "SIMULATION_CANDIDATE_SNAPSHOT_INVALID",
      "Invalid frozen candidate snapshot",
    ]);

    expect(query.mock.calls[3][0]).toContain("INSERT INTO simulation_audit_events");
    expect(query.mock.calls[3][0]).toContain("'SIMULATION_FAILED'");
    expect(JSON.parse(query.mock.calls[3][1][3])).toMatchObject({
      errorCode: "SIMULATION_CANDIDATE_SNAPSHOT_INVALID",
      executionAttempt: 3,
      leaseToken: "12",
    });

    expect(query.mock.calls[4][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("rolls back when the active lease is stale or fenced", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // active lease not found
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // ROLLBACK

    await expect(
      failSimulationRun(claim, "RUN_FAILURE", "Failure"),
    ).rejects.toThrow("SIMULATION_LEASE_LOST");

    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[2][0]).toBe("ROLLBACK");
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects invalid failure details before connecting", async () => {
    await expect(
      failSimulationRun(claim, " ", "Failure"),
    ).rejects.toThrow("Run failure code and message are required.");

    await expect(
      failSimulationRun(claim, "RUN_FAILURE", " "),
    ).rejects.toThrow("Run failure code and message are required.");

    expect(connect).not.toHaveBeenCalled();
  });
});