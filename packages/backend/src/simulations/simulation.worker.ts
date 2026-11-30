import { pool } from "../db/postgres.js";
import {
  SimulationInputError,
  type FrozenApplicationInput,
  type FrozenCandidatePolicy,
  type FrozenSimulationMember,
} from "./simulation.contracts.js";
import { createCanonicalSnapshot } from "./simulation.snapshot.js";
import { evaluateFrozenMember } from "./simulation.evaluator.js";
import {
  claimSimulationRun,
  type ClaimedSimulationRun,
} from "./simulation.worker-claim.js";
import { persistSimulationMemberResult } from "./simulation.worker-persist.js";
import { persistFailedSimulationMember } from "./simulation.worker-fail.js";
import { reconcileSimulationRun } from "./simulation.reconcile.js";
import { renewSimulationLease } from "./simulation.worker-lease.js";
import { failSimulationRun } from "./simulation.worker-run-fail.js";

interface CohortMemberRow {
  id: string;
  ordinal: number;
  source_case_id: string;
  source_decision_id: string | null;
  baseline_policy_version_id: string;
  baseline_recommendation: string | null;
  applicant_data_snapshot_json: unknown;
  baseline_results_snapshot_json: unknown;
  baseline_policy_snapshot_json: unknown;
  source_version_marker: string | null;
  input_hash: string;
  baseline_hash: string | null;
  member_status: "PENDING" | "COMPLETED" | "FAILED";
}

export interface SimulationWorkerPassResult {
  claimed: boolean;
  runId: string | null;
  processed: number;
  completed: number;
  failed: number;
  reconciliation: Awaited<ReturnType<typeof reconcileSimulationRun>> | null;
}

function decodeJson(value: unknown, field: string): unknown {
  if (typeof value !== "string") return value;

  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`${field} contains invalid JSON.`);
  }
}

function decodeCandidate(value: unknown): FrozenCandidatePolicy {
  const decoded = decodeJson(value, "Candidate policy snapshot");

  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
    throw new Error("Candidate policy snapshot must be an object.");
  }

  const candidate = decoded as Record<string, unknown>;

  if (
    !Array.isArray(candidate.rules) ||
    !(candidate.policyVersionId === null ||
      typeof candidate.policyVersionId === "string")
  ) {
    throw new Error("Candidate policy snapshot has an invalid structure.");
  }

  return {
    policyVersionId: candidate.policyVersionId,
    rules: candidate.rules as FrozenCandidatePolicy["rules"],
  };
}

function decodeApplicantData(value: unknown): Record<string, unknown> {
  const decoded = decodeJson(value, "Frozen applicant data");

  if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
    throw new Error("Frozen applicant data must be an object.");
  }

  return decoded as Record<string, unknown>;
}

function evaluationErrorCode(error: unknown): string {
  if (error instanceof SimulationInputError && error.code.trim()) {
    return error.code;
  }

  return "SIMULATION_MEMBER_EVALUATION_FAILED";
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) {
    return error.message;
  }

  return "Simulation member evaluation failed.";
}

async function loadFrozenMembers(
  claim: ClaimedSimulationRun,
): Promise<CohortMemberRow[]> {
  const result = await pool.query<CohortMemberRow>(
    `
      SELECT
        id,
        ordinal,
        source_case_id,
        source_decision_id,
        baseline_policy_version_id,
        baseline_recommendation,
        applicant_data_snapshot_json,
        baseline_results_snapshot_json,
        baseline_policy_snapshot_json,
        source_version_marker,
        input_hash,
        baseline_hash,
        member_status
      FROM simulation_cohort_members
      WHERE simulation_run_id = $1
      ORDER BY ordinal ASC, id ASC
    `,
    [claim.id],
  );

  return result.rows;
}

function verifyManifest(
  claim: ClaimedSimulationRun,
  rows: readonly CohortMemberRow[],
): void {
  if (rows.length !== Number(claim.cohort_count)) {
    throw new SimulationInputError(
      "SIMULATION_MANIFEST_HASH_MISMATCH",
      `Frozen cohort count mismatch: expected ${claim.cohort_count}, found ${rows.length}.`,
    );
  }

  const members = rows.map((row) => ({
    ordinal: Number(row.ordinal),
    sourceCaseId: row.source_case_id,
    sourceDecisionId: row.source_decision_id,
    inputHash: row.input_hash,
    baselineHash: row.baseline_hash,
  }));

  const actualHash = createCanonicalSnapshot({
    requestHash: claim.request_hash,
    candidateHash: claim.candidate_hash,
    members,
  }).sha256;

  if (actualHash !== claim.manifest_hash) {
    throw new SimulationInputError(
      "SIMULATION_MANIFEST_HASH_MISMATCH",
      "The frozen cohort manifest does not match its stored hash.",
    );
  }
}

function verifyCandidateHash(
  claim: ClaimedSimulationRun,
  candidate: FrozenCandidatePolicy,
): void {
  const actualHash = createCanonicalSnapshot(candidate).sha256;

  if (actualHash !== claim.candidate_hash) {
    throw new SimulationInputError(
      "SIMULATION_CANDIDATE_HASH_MISMATCH",
      "The candidate policy snapshot does not match its stored hash.",
    );
  }
}

function verifyFrozenMemberHashes(row: CohortMemberRow): void {
  let applicantData: unknown;

  try {
    applicantData = decodeJson(
      row.applicant_data_snapshot_json,
      "Frozen applicant data",
    );
  } catch (error) {
    throw new SimulationInputError(
      "SIMULATION_INPUT_HASH_MISMATCH",
      errorMessage(error),
    );
  }

  const actualInputHash = createCanonicalSnapshot({
    sourceCaseId: row.source_case_id,
    sourceDecisionId: row.source_decision_id,
    applicantData,
    baselineRecommendation: row.baseline_recommendation,
    baselinePolicyVersionId: row.baseline_policy_version_id,
    sourceVersionMarker: row.source_version_marker,
  }).sha256;

  if (
    typeof row.input_hash !== "string" ||
    !row.input_hash ||
    actualInputHash !== row.input_hash
  ) {
    throw new SimulationInputError(
      "SIMULATION_INPUT_HASH_MISMATCH",
      "Frozen applicant snapshot does not match its stored hash.",
    );
  }

  let baselinePolicySnapshot: unknown;
  let baselineResultsSnapshot: unknown;

  try {
    baselinePolicySnapshot = decodeJson(
      row.baseline_policy_snapshot_json,
      "Baseline policy snapshot",
    );
    baselineResultsSnapshot = decodeJson(
      row.baseline_results_snapshot_json,
      "Baseline results snapshot",
    );
  } catch (error) {
    throw new SimulationInputError(
      "SIMULATION_BASELINE_HASH_MISMATCH",
      errorMessage(error),
    );
  }

  const actualBaselineHash = createCanonicalSnapshot({
    baselineRecommendation: row.baseline_recommendation,
    baselinePolicyVersionId: row.baseline_policy_version_id,
    baselinePolicySnapshot,
    baselineResultsSnapshot,
  }).sha256;

  if (
    typeof row.baseline_hash !== "string" ||
    !row.baseline_hash ||
    actualBaselineHash !== row.baseline_hash
  ) {
    throw new SimulationInputError(
      "SIMULATION_BASELINE_HASH_MISMATCH",
      "Frozen baseline snapshots do not match their stored hash.",
    );
  }
}
function buildVerifiedMember(
  row: CohortMemberRow,
): FrozenSimulationMember {
  if (
    typeof row.source_case_id !== "string" ||
    !row.source_case_id ||
    typeof row.source_decision_id !== "string" ||
    !row.source_decision_id ||
    typeof row.baseline_policy_version_id !== "string" ||
    !row.baseline_policy_version_id ||
    typeof row.source_version_marker !== "string" ||
    !row.source_version_marker ||
    typeof row.input_hash !== "string" ||
    !row.input_hash
  ) {
    throw new SimulationInputError(
      "SIMULATION_INPUT_HASH_MISMATCH",
      "Frozen member input is missing a required hashed field.",
    );
  }

  const applicantData = decodeApplicantData(
    row.applicant_data_snapshot_json,
  );

  const frozenInput: FrozenApplicationInput = {
    sourceCaseId: row.source_case_id,
    sourceDecisionId: row.source_decision_id,
    applicantData,
    baselineRecommendation:
      row.baseline_recommendation as FrozenApplicationInput["baselineRecommendation"],
    baselinePolicyVersionId: row.baseline_policy_version_id,
    sourceVersionMarker: row.source_version_marker,
  };

  const actualInputHash = createCanonicalSnapshot(frozenInput).sha256;

  if (actualInputHash !== row.input_hash) {
    throw new SimulationInputError(
      "SIMULATION_INPUT_HASH_MISMATCH",
      "Frozen applicant input does not match its stored hash.",
    );
  }

  if (
    typeof row.baseline_hash !== "string" ||
    !row.baseline_hash
  ) {
    throw new SimulationInputError(
      "SIMULATION_BASELINE_HASH_MISMATCH",
      "Frozen baseline hash is missing.",
    );
  }

  let baselinePolicySnapshot: unknown;
  let baselineResultsSnapshot: unknown;

  try {
    baselinePolicySnapshot = decodeJson(
      row.baseline_policy_snapshot_json,
      "Baseline policy snapshot",
    );
    baselineResultsSnapshot = decodeJson(
      row.baseline_results_snapshot_json,
      "Baseline results snapshot",
    );
  } catch (error) {
    throw new SimulationInputError(
      "SIMULATION_BASELINE_HASH_MISMATCH",
      errorMessage(error),
    );
  }

  const actualBaselineHash = createCanonicalSnapshot({
    baselineRecommendation: row.baseline_recommendation,
    baselinePolicyVersionId: row.baseline_policy_version_id,
    baselinePolicySnapshot,
    baselineResultsSnapshot,
  }).sha256;

  if (actualBaselineHash !== row.baseline_hash) {
    throw new SimulationInputError(
      "SIMULATION_BASELINE_HASH_MISMATCH",
      "Frozen baseline snapshots do not match their stored hash.",
    );
  }

  return {
    ordinal: Number(row.ordinal),
    ...frozenInput,
    inputHash: row.input_hash,
    baselineHash: row.baseline_hash,
  };
}

/**
 * Processes at most one claimed run.
 *
 * The complete frozen manifest is verified before any member is evaluated.
 * Reclaimed runs include already-terminal members in manifest verification,
 * but only PENDING members are evaluated.
 * Evaluation runs outside database transactions.
 * All writes are delegated to the fenced Transaction C and D functions.
 */
export async function runSimulationWorkerPass(
  workerId: string,
  leaseSeconds: number,
): Promise<SimulationWorkerPassResult> {
  const claim: ClaimedSimulationRun | null =
    await claimSimulationRun(workerId, leaseSeconds);

  if (!claim) {
    return {
      claimed: false,
      runId: null,
      processed: 0,
      completed: 0,
      failed: 0,
      reconciliation: null,
    };
  }

  let candidate: FrozenCandidatePolicy;

  try {
    candidate = decodeCandidate(claim.candidate_policy_snapshot_json);
    verifyCandidateHash(claim, candidate);
  } catch (error) {
    const code =
      error instanceof SimulationInputError
        ? error.code
        : "SIMULATION_CANDIDATE_SNAPSHOT_INVALID";

    await failSimulationRun(claim, code, errorMessage(error));
    throw error;
  }

  const allMembers = await loadFrozenMembers(claim);

  try {
    verifyManifest(claim, allMembers);
  } catch (error) {
    await failSimulationRun(
      claim,
      "SIMULATION_MANIFEST_HASH_MISMATCH",
      errorMessage(error),
    );
    throw error;
  }

  // Verify the actual frozen snapshot contents for every cohort member,
  // including terminal members on reclaimed runs. This is integrity-only:
  // terminal members are never re-evaluated.
  try {
    for (const row of allMembers) {
      verifyFrozenMemberHashes(row);
    }
  } catch (error) {
    const code =
      error instanceof SimulationInputError
        ? error.code
        : "SIMULATION_FROZEN_SNAPSHOT_INVALID";

    await failSimulationRun(claim, code, errorMessage(error));
    throw error;
  }

  const pendingMembers = allMembers.filter(
    (row) => row.member_status === "PENDING",
  );

  let completed = 0;
  let failed = 0;

  for (const row of pendingMembers) {
    const leaseRenewedForMember = await renewSimulationLease(
      claim,
      leaseSeconds,
    );

    if (!leaseRenewedForMember) {
      throw new Error(
        "SIMULATION_LEASE_LOST: worker could not renew its lease during member processing.",
      );
    }

    let evaluation;

    try {
      const member = buildVerifiedMember(row);
      evaluation = evaluateFrozenMember(member, candidate);
    } catch (error) {
      await persistFailedSimulationMember(
        claim,
        row.id,
        evaluationErrorCode(error),
        errorMessage(error),
      );

      failed += 1;
      continue;
    }

    // Persistence errors, including lease loss, stop this pass immediately.
    await persistSimulationMemberResult(claim, row.id, evaluation);
    completed += 1;
  }

  const leaseRenewed = await renewSimulationLease(claim, leaseSeconds);

  if (!leaseRenewed) {
    throw new Error(
      "SIMULATION_LEASE_LOST: worker lease expired before reconciliation.",
    );
  }

  const reconciliation = await reconcileSimulationRun(claim);

  return {
    claimed: true,
    runId: claim.id,
    processed: pendingMembers.length,
    completed,
    failed,
    reconciliation,
  };
}