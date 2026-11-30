import { beforeEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { query },
}));

import { renewSimulationLease } from "../../src/simulations/simulation.worker-lease.js";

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

describe("simulation worker lease renewal", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renews an active lease using the existing fencing generation", async () => {
    query.mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 });

    const result = await renewSimulationLease(claim, 90);

    expect(result).toBe(true);
    expect(query).toHaveBeenCalledOnce();

    const [sql, parameters] = query.mock.calls[0];
    expect(sql).toContain("status = 'RUNNING'");
    expect(sql).toContain("lease_owner = $2");
    expect(sql).toContain("lease_token = $3");
    expect(sql).toContain("execution_attempt = $4");
    expect(sql).toContain("lease_expires_at > clock_timestamp()");
    expect(sql).toContain("clock_timestamp() + ($5 * INTERVAL '1 second')");
    expect(parameters).toEqual(["run-1", "worker-1", "12", 3, 90]);
  });

  it("returns false when the claim is stale or no longer owned", async () => {
    query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

    const result = await renewSimulationLease(claim, 90);

    expect(result).toBe(false);
    expect(query).toHaveBeenCalledOnce();
  });

  it("rejects invalid lease durations without querying the database", async () => {
    await expect(renewSimulationLease(claim, 0)).rejects.toThrow(
      "leaseSeconds must be a positive integer.",
    );
    await expect(renewSimulationLease(claim, -1)).rejects.toThrow(
      "leaseSeconds must be a positive integer.",
    );
    await expect(renewSimulationLease(claim, 1.5)).rejects.toThrow(
      "leaseSeconds must be a positive integer.",
    );

    expect(query).not.toHaveBeenCalled();
  });
});