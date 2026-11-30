import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { connect },
}));

import { persistFailedSimulationMember } from "../../src/simulations/simulation.worker-fail.js";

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

describe("simulation worker member failure", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });
  });

  it("persists a member failure, updates its status, and audits the event", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{ id: "member-1", member_status: "PENDING" }],
        rowCount: 1,
      }) // member
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // result insert
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // member update
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // audit insert
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // final lease check
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await persistFailedSimulationMember(
      claim,
      "member-1",
      "INVALID_INPUT",
      "Frozen application input is invalid",
    );

    expect(result).toMatchObject({
      cohortMemberId: "member-1",
      alreadyPersisted: false,
    });
    expect(result.applicationResultId).toBeTruthy();

    expect(query.mock.calls[3][0]).toContain("INSERT INTO simulation_application_results");
    expect(query.mock.calls[3][0]).toContain("'FAILED'");
    expect(query.mock.calls[3][1]).toEqual([
      result.applicationResultId,
      "run-1",
      "member-1",
      "decision-evaluator-v1",
      "INVALID_INPUT",
      "Frozen application input is invalid",
    ]);

    expect(query.mock.calls[4][0]).toContain("member_status = 'FAILED'");
    expect(query.mock.calls[4][1]).toEqual([
      "member-1",
      "run-1",
      "INVALID_INPUT",
      "Frozen application input is invalid",
    ]);

    expect(query.mock.calls[5][0]).toContain("INSERT INTO simulation_audit_events");
    expect(query.mock.calls[5][0]).toContain("'MEMBER_FAILED'");
    expect(JSON.parse(query.mock.calls[5][1][3])).toMatchObject({
      cohortMemberId: "member-1",
      errorCode: "INVALID_INPUT",
      executionAttempt: 3,
      leaseToken: "12",
    });

    expect(query.mock.calls[6][0]).toContain("lease_expires_at > clock_timestamp()");
    expect(query.mock.calls[7][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("returns the existing failure result on an idempotent retry", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{ id: "member-1", member_status: "FAILED" }],
        rowCount: 1,
      }) // failed member
      .mockResolvedValueOnce({
        rows: [{ id: "existing-result-1" }],
        rowCount: 1,
      }) // existing result
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await persistFailedSimulationMember(
      claim,
      "member-1",
      "INVALID_INPUT",
      "Retry message",
    );

    expect(result).toEqual({
      applicationResultId: "existing-result-1",
      cohortMemberId: "member-1",
      alreadyPersisted: true,
    });
    expect(query).toHaveBeenCalledTimes(5);
    expect(query.mock.calls[4][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects a stale lease and rolls back", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // active run missing
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // ROLLBACK

    await expect(
      persistFailedSimulationMember(claim, "member-1", "INVALID_INPUT", "Failure"),
    ).rejects.toThrow("SIMULATION_LEASE_LOST");

    expect(query.mock.calls[2][0]).toBe("ROLLBACK");
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects invalid failure details before connecting", async () => {
    await expect(
      persistFailedSimulationMember(claim, " ", "INVALID_INPUT", "Failure"),
    ).rejects.toThrow("cohortMemberId is required.");

    await expect(
      persistFailedSimulationMember(claim, "member-1", " ", "Failure"),
    ).rejects.toThrow("errorCode is required.");

    await expect(
      persistFailedSimulationMember(claim, "member-1", "INVALID_INPUT", " "),
    ).rejects.toThrow("errorMessage is required.");

    expect(connect).not.toHaveBeenCalled();
  });
});