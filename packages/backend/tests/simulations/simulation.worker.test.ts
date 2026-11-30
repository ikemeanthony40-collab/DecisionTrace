import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCanonicalSnapshot } from "../../src/simulations/simulation.snapshot.js";

const mocks = vi.hoisted(() => ({
  poolQuery: vi.fn(),
  claim: vi.fn(),
  evaluate: vi.fn(),
  persistSuccess: vi.fn(),
  persistFailure: vi.fn(),
  reconcile: vi.fn(),
  renew: vi.fn(),
  failRun: vi.fn(),
}));

vi.mock("../../src/db/postgres.js", () => ({
  pool: { query: mocks.poolQuery },
}));

vi.mock("../../src/simulations/simulation.worker-claim.js", () => ({
  claimSimulationRun: mocks.claim,
}));

vi.mock("../../src/simulations/simulation.evaluator.js", () => ({
  evaluateFrozenMember: mocks.evaluate,
}));

vi.mock("../../src/simulations/simulation.worker-persist.js", () => ({
  persistSimulationMemberResult: mocks.persistSuccess,
}));

vi.mock("../../src/simulations/simulation.worker-fail.js", () => ({
  persistFailedSimulationMember: mocks.persistFailure,
}));

vi.mock("../../src/simulations/simulation.reconcile.js", () => ({
  reconcileSimulationRun: mocks.reconcile,
}));

vi.mock("../../src/simulations/simulation.worker-lease.js", () => ({
  renewSimulationLease: mocks.renew,
}));

vi.mock("../../src/simulations/simulation.worker-run-fail.js", () => ({
  failSimulationRun: mocks.failRun,
}));

import { runSimulationWorkerPass } from "../../src/simulations/simulation.worker.js";

const candidatePolicy = {
  policyVersionId: "candidate-v2",
  rules: [],
};

const candidateHash = createCanonicalSnapshot(candidatePolicy).sha256;
const requestHash = "request-hash";

const member = (id: string) => {
  const sourceCaseId = `case-${id}`;
  const sourceDecisionId = `decision-${id}`;
  const applicantData = { monthlyIncome: 75000 };
  const baselineRecommendation = "DENIED";
  const baselinePolicyVersionId = "baseline-v1";
  const sourceVersionMarker = "source-v1";
  const baselinePolicySnapshot: unknown[] = [];
  const baselineResultsSnapshot: unknown[] = [];

  const inputHash = createCanonicalSnapshot({
    sourceCaseId,
    sourceDecisionId,
    applicantData,
    baselineRecommendation,
    baselinePolicyVersionId,
    sourceVersionMarker,
  }).sha256;

  const baselineHash = createCanonicalSnapshot({
    baselineRecommendation,
    baselinePolicyVersionId,
    baselinePolicySnapshot,
    baselineResultsSnapshot,
  }).sha256;

  return {
    id,
    ordinal: id === "member-1" ? 1 : 2,
    source_case_id: sourceCaseId,
    source_decision_id: sourceDecisionId,
    baseline_policy_version_id: baselinePolicyVersionId,
    baseline_recommendation: baselineRecommendation,
    applicant_data_snapshot_json: applicantData,
    baseline_results_snapshot_json: baselineResultsSnapshot,
    baseline_policy_snapshot_json: baselinePolicySnapshot,
    source_version_marker: sourceVersionMarker,
    input_hash: inputHash,
    baseline_hash: baselineHash,
    member_status: "PENDING" as const,
  };
};

const makeClaim = (rows: ReturnType<typeof member>[]) => {
  const manifestHash = createCanonicalSnapshot({
    requestHash,
    candidateHash,
    members: rows.map((row) => ({
      ordinal: row.ordinal,
      sourceCaseId: row.source_case_id,
      sourceDecisionId: row.source_decision_id,
      inputHash: row.input_hash,
      baselineHash: row.baseline_hash,
    })),
  }).sha256;

  return {
    id: "run-1",
    created_by: "admin-1",
    request_hash: requestHash,
    status: "RUNNING" as const,
    execution_attempt: 2,
    lease_owner: "worker-1",
    lease_token: "8",
    lease_expires_at: new Date("2026-11-29T06:00:00.000Z"),
    cohort_count: rows.length,
    candidate_policy_snapshot_json: candidatePolicy,
    candidate_hash: candidateHash,
    manifest_hash: manifestHash,
    evaluator_version: "decision-evaluator-v1",
    input_schema_version: "1",
  };
};

let claim = makeClaim([member("member-1")]);

const evaluation = {
  recommendation: "APPROVED" as const,
  escalationReasons: [],
  recommendationChanged: true,
  ruleResults: [],
  evaluatedAt: "2026-11-29T06:00:00.000Z",
  evaluatorContractVersion: "decision-evaluator-v1",
};

describe("simulation worker orchestration", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    claim = makeClaim([member("member-1")]);
    mocks.claim.mockResolvedValue(claim);
    mocks.poolQuery.mockResolvedValue({
      rows: [member("member-1")],
      rowCount: 1,
    });
    mocks.evaluate.mockReturnValue(evaluation);
    mocks.persistSuccess.mockResolvedValue({
      applicationResultId: "result-1",
      cohortMemberId: "member-1",
      alreadyPersisted: false,
    });
    mocks.persistFailure.mockResolvedValue({
      applicationResultId: "failed-result-1",
      cohortMemberId: "member-1",
      alreadyPersisted: false,
    });
    mocks.reconcile.mockResolvedValue({
      status: "COMPLETED",
      cohortCount: 1,
      completedCount: 1,
      failedCount: 0,
    });
    mocks.renew.mockResolvedValue(true);
    mocks.failRun.mockResolvedValue(undefined);
  });

  it("returns a clean no-op when no run can be claimed", async () => {
    mocks.claim.mockResolvedValue(null);

    const result = await runSimulationWorkerPass("worker-1", 60);

    expect(result).toEqual({
      claimed: false,
      runId: null,
      processed: 0,
      completed: 0,
      failed: 0,
      reconciliation: null,
    });

    expect(mocks.poolQuery).not.toHaveBeenCalled();
    expect(mocks.evaluate).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("evaluates and persists members before reconciliation", async () => {
    const result = await runSimulationWorkerPass("worker-1", 60);

    expect(result).toMatchObject({
      claimed: true,
      runId: "run-1",
      processed: 1,
      completed: 1,
      failed: 0,
      reconciliation: { status: "COMPLETED" },
    });

    expect(mocks.claim).toHaveBeenCalledWith("worker-1", 60);
    expect(mocks.poolQuery).toHaveBeenCalledOnce();
    expect(mocks.renew).toHaveBeenCalledTimes(2);
    expect(mocks.evaluate).toHaveBeenCalledOnce();
    expect(mocks.persistSuccess).toHaveBeenCalledWith(
      claim,
      "member-1",
      evaluation,
    );
    expect(mocks.persistFailure).not.toHaveBeenCalled();
    expect(mocks.reconcile).toHaveBeenCalledWith(claim);
  });

  it("records a member evaluation failure and continues with the next member", async () => {
    const rows = [member("member-1"), member("member-2")];
    claim = makeClaim(rows);
    mocks.claim.mockResolvedValue(claim);
    mocks.poolQuery.mockResolvedValue({
      rows,
      rowCount: rows.length,
    });

    mocks.evaluate
      .mockImplementationOnce(() => {
        throw new Error("Invalid frozen applicant data");
      })
      .mockReturnValueOnce(evaluation);

    const result = await runSimulationWorkerPass("worker-1", 60);

    expect(result).toMatchObject({
      claimed: true,
      processed: 2,
      completed: 1,
      failed: 1,
    });

    expect(mocks.persistFailure).toHaveBeenCalledWith(
      claim,
      "member-1",
      "SIMULATION_MEMBER_EVALUATION_FAILED",
      "Invalid frozen applicant data",
    );

    expect(mocks.persistSuccess).toHaveBeenCalledWith(
      claim,
      "member-2",
      evaluation,
    );

    expect(mocks.renew).toHaveBeenCalledTimes(3);
    expect(mocks.reconcile).toHaveBeenCalledOnce();
  });

  it("detects tampered snapshots belonging to already-completed members", async () => {
    const completedMember = {
      ...member("member-1"),
      member_status: "COMPLETED" as const,
      applicant_data_snapshot_json: { monthlyIncome: 999999 },
    };

    claim = makeClaim([completedMember]);
    mocks.claim.mockResolvedValue(claim);
    mocks.poolQuery.mockResolvedValue({
      rows: [completedMember],
      rowCount: 1,
    });

    await expect(
      runSimulationWorkerPass("worker-1", 60),
    ).rejects.toThrow(
      "Frozen applicant snapshot does not match its stored hash.",
    );

    expect(mocks.failRun).toHaveBeenCalledWith(
      claim,
      "SIMULATION_INPUT_HASH_MISMATCH",
      "Frozen applicant snapshot does not match its stored hash.",
    );
    expect(mocks.evaluate).not.toHaveBeenCalled();
    expect(mocks.persistSuccess).not.toHaveBeenCalled();
    expect(mocks.persistFailure).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("detects tampered baseline snapshots belonging to already-failed members", async () => {
    const failedMember = {
      ...member("member-1"),
      member_status: "FAILED" as const,
      baseline_results_snapshot_json: [{ tampered: true }],
    };

    claim = makeClaim([failedMember]);
    mocks.claim.mockResolvedValue(claim);
    mocks.poolQuery.mockResolvedValue({
      rows: [failedMember],
      rowCount: 1,
    });

    await expect(
      runSimulationWorkerPass("worker-1", 60),
    ).rejects.toThrow(
      "Frozen baseline snapshots do not match their stored hash.",
    );

    expect(mocks.failRun).toHaveBeenCalledWith(
      claim,
      "SIMULATION_BASELINE_HASH_MISMATCH",
      "Frozen baseline snapshots do not match their stored hash.",
    );
    expect(mocks.evaluate).not.toHaveBeenCalled();
    expect(mocks.persistSuccess).not.toHaveBeenCalled();
    expect(mocks.persistFailure).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });
  it("terminalizes an invalid candidate snapshot and propagates the error", async () => {
    const invalidClaim = {
      ...claim,
      candidate_policy_snapshot_json: {
        policyVersionId: "candidate-v2",
        rules: "not-an-array",
      },
    };
    mocks.claim.mockResolvedValue(invalidClaim);

    await expect(
      runSimulationWorkerPass("worker-1", 60),
    ).rejects.toThrow("Candidate policy snapshot has an invalid structure.");

    expect(mocks.failRun).toHaveBeenCalledWith(
      invalidClaim,
      "SIMULATION_CANDIDATE_SNAPSHOT_INVALID",
      "Candidate policy snapshot has an invalid structure.",
    );
    expect(mocks.poolQuery).not.toHaveBeenCalled();
    expect(mocks.evaluate).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("stops immediately when the worker cannot renew its lease", async () => {
    mocks.renew.mockResolvedValue(false);

    await expect(
      runSimulationWorkerPass("worker-1", 60),
    ).rejects.toThrow("SIMULATION_LEASE_LOST");

    expect(mocks.poolQuery).toHaveBeenCalledOnce();
    expect(mocks.evaluate).not.toHaveBeenCalled();
    expect(mocks.persistSuccess).not.toHaveBeenCalled();
    expect(mocks.persistFailure).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("propagates pending-member load failures without misclassifying the run", async () => {
    mocks.poolQuery.mockRejectedValue(
      new Error("Database connection interrupted"),
    );

    await expect(
      runSimulationWorkerPass("worker-1", 60),
    ).rejects.toThrow("Database connection interrupted");

    expect(mocks.failRun).not.toHaveBeenCalled();
    expect(mocks.evaluate).not.toHaveBeenCalled();
    expect(mocks.persistFailure).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });
});