import { beforeEach, describe, expect, it, vi } from "vitest";

const { connect, query, release } = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { connect },
}));

import type { SimulationEvaluation } from "../../src/simulations/simulation.contracts.js";
import type { ClaimedSimulationRun } from "../../src/simulations/simulation.worker-claim.js";
import { persistSimulationMemberResult } from "../../src/simulations/simulation.worker-persist.js";

const claim: ClaimedSimulationRun = {
  id: "run-1",
  created_by: "admin-1",
  status: "RUNNING",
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

const evaluation: SimulationEvaluation = {
  recommendation: "APPROVED",
  escalationReasons: [],
  recommendationChanged: true,
  evaluatedAt: "2026-11-29T06:00:00.000Z",
  evaluatorContractVersion: "decision-evaluator-v1",
  ruleResults: [
    {
      candidateRuleId: "candidate-rule-1",
      logicalRuleId: "income-minimum",
      ruleVersion: 2,
      ruleName: "Minimum income",
      ruleType: "numeric-threshold",
      targetField: "monthlyIncome",
      operator: ">=",
      thresholdJson: "50000",
      evidencePassage: "Monthly income must be at least 50000.",
      status: "PASS",
      observedValue: 75000,
      explanation: "The applicant meets the minimum income threshold.",
    },
  ],
};

describe("simulation worker success persistence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    connect.mockResolvedValue({ query, release });
  });

  it("atomically persists the application result, rule snapshots, and completed member status", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{
          id: "member-1",
          baseline_recommendation: "DENIED",
          member_status: "PENDING",
        }],
        rowCount: 1,
      }) // member
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // application result
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // rule result
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // member update
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // final lease
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await persistSimulationMemberResult(
      claim,
      "member-1",
      evaluation,
    );

    expect(result).toMatchObject({
      cohortMemberId: "member-1",
      alreadyPersisted: false,
    });
    expect(result.applicationResultId).toBeTruthy();

    expect(query.mock.calls[1][0]).toContain("lease_owner = $2");
    expect(query.mock.calls[1][0]).toContain("lease_token = $3");
    expect(query.mock.calls[1][0]).toContain("lease_expires_at > clock_timestamp()");
    expect(query.mock.calls[1][1]).toEqual([
      "run-1",
      "worker-1",
      "12",
      3,
    ]);

    expect(query.mock.calls[3][0]).toContain(
      "INSERT INTO simulation_application_results",
    );
    expect(query.mock.calls[3][0]).toContain("'COMPLETED'");
    expect(query.mock.calls[3][1]).toEqual([
      result.applicationResultId,
      "run-1",
      "member-1",
      "APPROVED",
      "[]",
      true,
      evaluation.evaluatedAt,
      "decision-evaluator-v1",
    ]);

    expect(query.mock.calls[4][0]).toContain(
      "INSERT INTO simulation_rule_results",
    );
    expect(query.mock.calls[4][1]).toEqual([
      expect.any(String),
      "run-1",
      result.applicationResultId,
      "candidate-rule-1",
      "income-minimum",
      2,
      "Minimum income",
      "numeric-threshold",
      "monthlyIncome",
      ">=",
      "50000",
      "Monthly income must be at least 50000.",
      "PASS",
      "75000",
      "The applicant meets the minimum income threshold.",
    ]);

    expect(query.mock.calls[5][0]).toContain(
      "member_status = 'COMPLETED'",
    );
    expect(query.mock.calls[5][1]).toEqual(["member-1", "run-1"]);

    expect(query.mock.calls[6][0]).toContain(
      "lease_expires_at > clock_timestamp()",
    );
    expect(query.mock.calls[7][0]).toBe("COMMIT");
    expect(release).toHaveBeenCalledOnce();
  });

  it("stores a null recommendation comparison when the baseline is unavailable", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{
          id: "member-1",
          baseline_recommendation: null,
          member_status: "PENDING",
        }],
        rowCount: 1,
      }) // member
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // application result
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // rule result
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // member update
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // final lease
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    await persistSimulationMemberResult(claim, "member-1", evaluation);

    expect(query.mock.calls[3][1][5]).toBeNull();
    expect(query.mock.calls[7][0]).toBe("COMMIT");
  });

  it("returns the existing result on an idempotent retry without inserting duplicates", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{
          id: "member-1",
          baseline_recommendation: "DENIED",
          member_status: "COMPLETED",
        }],
        rowCount: 1,
      }) // member
      .mockResolvedValueOnce({
        rows: [{ id: "existing-result-1" }],
        rowCount: 1,
      }) // existing application result
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // lease still valid
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // COMMIT

    const result = await persistSimulationMemberResult(
      claim,
      "member-1",
      evaluation,
    );

    expect(result).toEqual({
      applicationResultId: "existing-result-1",
      cohortMemberId: "member-1",
      alreadyPersisted: true,
    });
    expect(query).toHaveBeenCalledTimes(6);
    expect(query.mock.calls[5][0]).toBe("COMMIT");
    expect(query.mock.calls.some(([sql]) =>
      String(sql).includes("INSERT INTO simulation_application_results"),
    )).toBe(false);
    expect(query.mock.calls.some(([sql]) =>
      String(sql).includes("INSERT INTO simulation_rule_results"),
    )).toBe(false);
    expect(release).toHaveBeenCalledOnce();
  });

  it("rolls back the application result if a rule-result insert fails", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{
          id: "member-1",
          baseline_recommendation: "DENIED",
          member_status: "PENDING",
        }],
        rowCount: 1,
      }) // member
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // application result
      .mockRejectedValueOnce(new Error("Rule snapshot insert failed")) // rule result
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // ROLLBACK

    await expect(
      persistSimulationMemberResult(claim, "member-1", evaluation),
    ).rejects.toThrow("Rule snapshot insert failed");

    expect(query.mock.calls[5][0]).toBe("ROLLBACK");
    expect(query.mock.calls.some(([sql]) =>
      String(sql).includes("UPDATE simulation_cohort_members"),
    )).toBe(false);
    expect(release).toHaveBeenCalledOnce();
  });

  it("rolls back all result writes when the final lease check fails", async () => {
    query
      .mockResolvedValueOnce({ rows: [], rowCount: null }) // BEGIN
      .mockResolvedValueOnce({ rows: [{ id: "run-1" }], rowCount: 1 }) // active run
      .mockResolvedValueOnce({
        rows: [{
          id: "member-1",
          baseline_recommendation: "DENIED",
          member_status: "PENDING",
        }],
        rowCount: 1,
      }) // member
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // application result
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // rule result
      .mockResolvedValueOnce({ rows: [], rowCount: 1 }) // member update
      .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // final lease lost
      .mockResolvedValueOnce({ rows: [], rowCount: null }); // ROLLBACK

    await expect(
      persistSimulationMemberResult(claim, "member-1", evaluation),
    ).rejects.toThrow("SIMULATION_LEASE_LOST");

    expect(query.mock.calls[7][0]).toBe("ROLLBACK");
    expect(query.mock.calls.some(([sql]) =>
      String(sql).includes("COMMIT"),
    )).toBe(false);
    expect(release).toHaveBeenCalledOnce();
  });

  it("rejects invalid evaluation data before connecting", async () => {
    const invalidEvaluation = {
      ...evaluation,
      evaluatorContractVersion: "wrong-version",
    };

    await expect(
      persistSimulationMemberResult(
        claim,
        "member-1",
        invalidEvaluation,
      ),
    ).rejects.toThrow(
      "Evaluator contract version does not match the claimed run.",
    );

    await expect(
      persistSimulationMemberResult(
        claim,
        " ",
        evaluation,
      ),
    ).rejects.toThrow("cohortMemberId is required.");

    expect(connect).not.toHaveBeenCalled();
  });
});