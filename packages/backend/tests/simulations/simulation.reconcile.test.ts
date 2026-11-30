import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { connect },
}));

import { reconcileSimulationRun } from "../../src/simulations/simulation.reconcile.js";

const claim = {
  id: "run-1",
  created_by: "admin-1",
  status: "RUNNING" as const,
  execution_attempt: 3,
  lease_owner: "worker-1",
  lease_token: "12",
  lease_expires_at: new Date("2026-11-29T06:00:00.000Z"),
  cohort_count: 2,
  candidate_policy_snapshot_json: { rules: [] },
  candidate_hash: "candidate-hash",
  manifest_hash: "manifest-hash",
  evaluator_version: "decision-evaluator-v1",
  input_schema_version: "1",
};

function counts(overrides: Record<string, number> = {}) {
  return {
    total_members: 2,
    completed_members: 2,
    failed_members: 0,
    pending_members: 0,
    total_results: 2,
    completed_results: 2,
    failed_results: 0,
    inconsistent_members: 0,
    ...overrides,
  };
}

function queueStart(memberCounts: ReturnType<typeof counts>) {
  query
    .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
    .mockResolvedValueOnce({
      rows: [{ id: "run-1", cohort_count: 2 }],
      rowCount: 1,
    }) // active run
    .mockResolvedValueOnce({
      rows: [memberCounts],
      rowCount: 1,
    }); // cohort and result counts
}

function queueImpactAndRules() {
  query
    .mockResolvedValueOnce({
      rows: [{
        comparable_baseline_count: 2,
        recommendation_changed_count: 1,
        approved_count: 1,
        denied_count: 1,
        escalated_count: 0,
      }],
      rowCount: 1,
    }) // recommendation impact
    .mockResolvedValueOnce({
      rows: [
        { result_status: "PASS", result_count: 4 },
        { result_status: "FAIL", result_count: 2 },
        { result_status: "MISSING_INFO", result_count: 1 },
      ],
      rowCount: 3,
    }); // rule results
}

describe("simulation reconciliation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });
  });

  it("finalizes a fully successful cohort as COMPLETED", async () => {
    queueStart(counts());
    queueImpactAndRules();

    query
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // terminal update
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // audit
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await reconcileSimulationRun(claim);

    expect(result.status).toBe("COMPLETED");
    expect(result.finalized).toBe(true);
    expect(result.metrics).toMatchObject({
      total: 2,
      completed: 2,
      failed: 0,
      pending: 0,
      recommendationChangedCount: 1,
      comparableBaselineCount: 2,
      recommendationChangeRate: 0.5,
      recommendations: {
        APPROVED: 1,
        DENIED: 1,
        ESCALATED: 0,
      },
      ruleResults: {
        PASS: 4,
        FAIL: 2,
        MISSING_INFO: 1,
      },
    });

    expect(query.mock.calls[5][0]).toContain("completed_at = clock_timestamp()");
    expect(query.mock.calls[5][0]).toContain("lease_owner = NULL");
    expect(query.mock.calls[6][0]).toContain("INSERT INTO simulation_audit_events");
    expect(query.mock.calls[6][1][2]).toBe("SIMULATION_COMPLETED");
    expect(query.mock.calls[7][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("finalizes mixed member outcomes as PARTIAL", async () => {
    queueStart(counts({
      completed_members: 1,
      failed_members: 1,
      total_results: 2,
      completed_results: 1,
      failed_results: 1,
    }));
    queueImpactAndRules();

    query
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // terminal update
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // audit
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await reconcileSimulationRun(claim);

    expect(result.status).toBe("PARTIAL");
    expect(result.finalized).toBe(true);
    expect(result.metrics).toMatchObject({
      total: 2,
      completed: 1,
      failed: 1,
      pending: 0,
    });
    expect(query.mock.calls[6][1][2]).toBe("SIMULATION_PARTIAL");
    expect(query.mock.calls[7][0]).toBe("COMMIT");
  });

  it("finalizes an all-failed cohort as FAILED", async () => {
    queueStart(counts({
      completed_members: 0,
      failed_members: 2,
      total_results: 2,
      completed_results: 0,
      failed_results: 2,
    }));

    query
      .mockResolvedValueOnce({
        rows: [{
          comparable_baseline_count: 0,
          recommendation_changed_count: 0,
          approved_count: 0,
          denied_count: 0,
          escalated_count: 0,
        }],
        rowCount: 1,
      }) // recommendation impact
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // rule results
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // terminal update
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // audit
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await reconcileSimulationRun(claim);

    expect(result.status).toBe("FAILED");
    expect(result.finalized).toBe(true);
    expect(result.metrics.recommendationChangeRate).toBeNull();
    expect(result.metrics.comparableBaselineCount).toBe(0);
    expect(query.mock.calls[5][1][4]).toBe("FAILED");
    expect(query.mock.calls[6][1][2]).toBe("SIMULATION_FAILED");
  });

  it("keeps a run RUNNING when members are still pending", async () => {
    queueStart(counts({
      completed_members: 1,
      failed_members: 0,
      pending_members: 1,
      total_results: 1,
      completed_results: 1,
      failed_results: 0,
    }));
    queueImpactAndRules();

    query
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // progress update
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await reconcileSimulationRun(claim);

    expect(result.status).toBe("RUNNING");
    expect(result.finalized).toBe(false);
    expect(result.metrics).toMatchObject({
      total: 2,
      completed: 1,
      failed: 0,
      pending: 1,
    });
    expect(query.mock.calls[5][0]).toContain("SET metrics_json = $5::jsonb");
    expect(query.mock.calls[5][0]).not.toContain("lease_owner = NULL");
    expect(query.mock.calls[6][0]).toBe("COMMIT");
  });

  it("fails and audits a cohort count integrity violation", async () => {
    queueStart(counts({
      total_members: 1,
      completed_members: 0,
      failed_members: 0,
      pending_members: 1,
      total_results: 0,
      completed_results: 0,
      failed_results: 0,
    }));

    query
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // failure update
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // integrity audit
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await reconcileSimulationRun(claim);

    expect(result.status).toBe("FAILED");
    expect(result.finalized).toBe(true);
    expect(result.integrityError).toContain(
      "Frozen cohort count mismatch: expected 2, found 1.",
    );
    expect(query.mock.calls[3][1][5]).toBe("SIMULATION_RECONCILIATION_INTEGRITY_ERROR");
    expect(query.mock.calls[4][0]).toContain("'RECONCILIATION_FAILED'");
    expect(query.mock.calls[5][0]).toBe("COMMIT");
  });

  it("rejects a stale or fenced lease and rolls back", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // active run missing
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // ROLLBACK

    await expect(reconcileSimulationRun(claim)).rejects.toThrow(
      "SIMULATION_LEASE_LOST",
    );

    expect(query.mock.calls[2][0]).toBe("ROLLBACK");
    expect(release).toHaveBeenCalledOnce();
  });

  it("does not share nested metric objects between reconciliations", async () => {
    queueStart(counts());
    queueImpactAndRules();

    query
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: null });

    const first = await reconcileSimulationRun(claim);

    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });

    queueStart(counts());
    query
      .mockResolvedValueOnce({
        rows: [{
          comparable_baseline_count: 0,
          recommendation_changed_count: 0,
          approved_count: 2,
          denied_count: 0,
          escalated_count: 0,
        }],
        rowCount: 1,
      })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // no rule results
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: null });

    const second = await reconcileSimulationRun(claim);

    expect(first.metrics.ruleResults).toEqual({
      PASS: 4,
      FAIL: 2,
      MISSING_INFO: 1,
    });
    expect(second.metrics.ruleResults).toEqual({
      PASS: 0,
      FAIL: 0,
      MISSING_INFO: 0,
    });
    expect(second.metrics.recommendationChangeRate).toBeNull();
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects an invalid claim before connecting", async () => {
    await expect(
      reconcileSimulationRun({ ...claim, lease_owner: "" }),
    ).rejects.toThrow("A valid simulation run claim is required.");

    expect(connect).not.toHaveBeenCalled();
  });
});