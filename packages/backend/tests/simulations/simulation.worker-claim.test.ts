import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { connect },
}));

import { claimSimulationRun } from "../../src/simulations/simulation.worker-claim.js";

const queuedRun = {
  id: "run-1",
  created_by: "admin-1",
  status: "RUNNING" as const,
  execution_attempt: 1,
  lease_owner: "worker-1",
  lease_token: "8",
  lease_expires_at: new Date("2026-11-29T06:00:00.000Z"),
  cohort_count: 3,
  candidate_policy_snapshot_json: { rules: [] },
  candidate_hash: "candidate-hash",
  manifest_hash: "manifest-hash",
  evaluator_version: "decision-evaluator-v1",
  input_schema_version: "1",
};

describe("simulation worker claim", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });
  });

  it("returns null and commits when no run is available", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: null });

    const result = await claimSimulationRun("worker-1", 60);

    expect(result).toBeNull();
    expect(query).toHaveBeenCalledTimes(3);
    expect(query.mock.calls[1][0]).toContain("FOR UPDATE SKIP LOCKED");
    expect(query.mock.calls[2][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("claims a queued run and records its execution-started audit event", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null })
      .mockResolvedValueOnce({
        rows: [{ id: "run-1", status: "QUEUED", created_by: "admin-1" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [queuedRun], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: null });

    const result = await claimSimulationRun("worker-1", 60);

    expect(result).toEqual(queuedRun);
    expect(query.mock.calls[2][0]).toContain("lease_token = lease_token + 1");
    expect(query.mock.calls[2][1]).toEqual(["run-1", "worker-1", 60]);

    const auditCall = query.mock.calls[3];
    expect(auditCall[0]).toContain("INSERT INTO simulation_audit_events");
    expect(auditCall[1][2]).toBe("EXECUTION_STARTED");
    expect(JSON.parse(auditCall[1][4])).toMatchObject({
      workerId: "worker-1",
      leaseToken: "8",
      attempt: 1,
    });

    expect(query.mock.calls[4][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("reclaims an expired run and records the reclaim event", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null })
      .mockResolvedValueOnce({
        rows: [{ id: "run-1", status: "RUNNING", created_by: "admin-1" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [queuedRun], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: null });

    await claimSimulationRun("worker-1", 60);

    expect(query.mock.calls[1][0]).toContain("lease_expires_at <= NOW()");
    expect(query.mock.calls[3][1][2]).toBe("EXECUTION_RECLAIMED");
    expect(query.mock.calls[4][0]).toBe("COMMIT");
  });

  it("rejects invalid worker and lease values before connecting", async () => {
    await expect(claimSimulationRun(" ", 60)).rejects.toThrow("workerId is required");
    await expect(claimSimulationRun("worker-1", 0)).rejects.toThrow(
      "leaseSeconds must be a positive integer",
    );
    await expect(claimSimulationRun("worker-1", 1.5)).rejects.toThrow(
      "leaseSeconds must be a positive integer",
    );

    expect(connect).not.toHaveBeenCalled();
  });

  it("rolls back when the claim update returns no run", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null })
      .mockResolvedValueOnce({
        rows: [{ id: "run-1", status: "QUEUED", created_by: "admin-1" }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 })
      .mockResolvedValueOnce({ rows: [], rowCount: null });

    await expect(claimSimulationRun("worker-1", 60)).rejects.toThrow(
      "SIMULATION_CLAIM_FAILED",
    );

    expect(query.mock.calls[3][0]).toBe("ROLLBACK");
    expect(release).toHaveBeenCalledOnce();
  });
});