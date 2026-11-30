import { randomUUID } from "node:crypto";
import { pool } from "../db/postgres.js";
import type { SimulationEvaluation } from "./simulation.contracts.js";
import type { ClaimedSimulationRun } from "./simulation.worker-claim.js";

export interface PersistedSimulationMemberResult {
  applicationResultId: string;
  cohortMemberId: string;
  alreadyPersisted: boolean;
}

const RECOMMENDATIONS = new Set(["APPROVED", "DENIED", "ESCALATED"]);
const RULE_STATUSES = new Set(["PASS", "FAIL", "MISSING_INFO"]);

function jsonValue(value: unknown, field: string): string {
  let encoded: string | undefined;

  try {
    encoded = JSON.stringify(value === undefined ? null : value);
  } catch {
    throw new Error(`${field} cannot be serialized as JSON.`);
  }

  if (encoded === undefined) {
    throw new Error(`${field} cannot be serialized as JSON.`);
  }

  return encoded;
}

function validateEvaluation(
  evaluation: SimulationEvaluation,
  expectedVersion: string,
): void {
  if (!evaluation || !RECOMMENDATIONS.has(evaluation.recommendation)) {
    throw new Error("Invalid simulation recommendation.");
  }

  if (evaluation.evaluatorContractVersion !== expectedVersion) {
    throw new Error("Evaluator contract version does not match the claimed run.");
  }

  if (!Array.isArray(evaluation.escalationReasons) ||
      !evaluation.escalationReasons.every((item) => typeof item === "string")) {
    throw new Error("Invalid simulation escalation reasons.");
  }

  if (!Array.isArray(evaluation.ruleResults)) {
    throw new Error("Invalid simulation rule results.");
  }

  if (typeof evaluation.evaluatedAt !== "string" ||
      !Number.isFinite(Date.parse(evaluation.evaluatedAt))) {
    throw new Error("Invalid simulation evaluation timestamp.");
  }

  const seen = new Set<string>();

  for (const rule of evaluation.ruleResults) {
    if (
      !rule ||
      typeof rule.candidateRuleId !== "string" ||
      !rule.candidateRuleId.trim() ||
      typeof rule.logicalRuleId !== "string" ||
      !rule.logicalRuleId.trim() ||
      !Number.isSafeInteger(rule.ruleVersion) ||
      rule.ruleVersion < 1 ||
      typeof rule.ruleName !== "string" ||
      typeof rule.ruleType !== "string" ||
      typeof rule.targetField !== "string" ||
      typeof rule.operator !== "string" ||
      typeof rule.evidencePassage !== "string" ||
      !RULE_STATUSES.has(rule.status) ||
      typeof rule.explanation !== "string"
    ) {
      throw new Error("Invalid or incomplete candidate rule result.");
    }

    if (seen.has(rule.candidateRuleId)) {
      throw new Error(`Duplicate candidate rule result: ${rule.candidateRuleId}`);
    }

    seen.add(rule.candidateRuleId);

    if (rule.thresholdJson !== null) {
      try {
        JSON.parse(rule.thresholdJson);
      } catch {
        throw new Error(`Invalid threshold JSON for candidate rule ${rule.candidateRuleId}.`);
      }
    }
  }
}

/**
 * Transaction C:
 * Atomically persists one completed member result and all its rule results.
 * Every write is fenced by the currently active run lease.
 * No production decision or policy tables are modified.
 */
export async function persistSimulationMemberResult(
  claim: ClaimedSimulationRun,
  cohortMemberId: string,
  evaluation: SimulationEvaluation,
): Promise<PersistedSimulationMemberResult> {
  if (!claim?.id || !claim.lease_owner || !claim.lease_token) {
    throw new Error("A valid simulation run claim is required.");
  }

  if (!cohortMemberId.trim()) {
    throw new Error("cohortMemberId is required.");
  }

  validateEvaluation(evaluation, claim.evaluator_version);

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const activeRun = await client.query(
      `SELECT id
         FROM simulation_runs
        WHERE id = $1
          AND status = 'RUNNING'
          AND lease_owner = $2
          AND lease_token = $3
          AND execution_attempt = $4
          AND lease_expires_at > clock_timestamp()
        FOR UPDATE`,
      [
        claim.id,
        claim.lease_owner,
        claim.lease_token,
        claim.execution_attempt,
      ],
    );

    if (activeRun.rowCount !== 1) {
      throw new Error("SIMULATION_LEASE_LOST: run claim is expired or fenced.");
    }

    const memberResult = await client.query<{
      id: string;
      baseline_recommendation: string | null;
      member_status: string;
    }>(
      `SELECT id, baseline_recommendation, member_status
         FROM simulation_cohort_members
        WHERE id = $1
          AND simulation_run_id = $2
        FOR UPDATE`,
      [cohortMemberId, claim.id],
    );

    if (memberResult.rowCount !== 1) {
      throw new Error("Simulation cohort member does not belong to the claimed run.");
    }

    const member = memberResult.rows[0]!;

    // A retry after a successful commit returns the existing result.
    if (member.member_status === "COMPLETED") {
      const existing = await client.query<{ id: string }>(
        `SELECT id
           FROM simulation_application_results
          WHERE cohort_member_id = $1
            AND simulation_run_id = $2
            AND execution_status = 'COMPLETED'`,
        [cohortMemberId, claim.id],
      );

      if (existing.rowCount !== 1) {
        throw new Error("Completed cohort member has no matching persisted result.");
      }

      const leaseStillValid = await client.query(
        `SELECT id
           FROM simulation_runs
          WHERE id = $1
            AND lease_token = $2
            AND execution_attempt = $3
            AND lease_expires_at > clock_timestamp()`,
        [claim.id, claim.lease_token, claim.execution_attempt],
      );

      if (leaseStillValid.rowCount !== 1) {
        throw new Error("SIMULATION_LEASE_LOST: lease expired during retry.");
      }

      await client.query("COMMIT");

      return {
        applicationResultId: existing.rows[0]!.id,
        cohortMemberId,
        alreadyPersisted: true,
      };
    }

    if (member.member_status !== "PENDING") {
      throw new Error(`Cohort member is not pending: ${member.member_status}`);
    }

    const recommendationChanged =
      member.baseline_recommendation === null
        ? null
        : evaluation.recommendation !== member.baseline_recommendation;

    const applicationResultId = randomUUID();

    await client.query(
      `INSERT INTO simulation_application_results (
         id,
         simulation_run_id,
         cohort_member_id,
         execution_status,
         simulated_recommendation,
         escalation_reasons_json,
         recommendation_changed,
         evaluated_at,
         evaluator_version,
         error_code,
         error_message
       )
       VALUES (
         $1, $2, $3, 'COMPLETED', $4, $5::jsonb,
         $6, $7::timestamptz, $8, NULL, NULL
       )`,
      [
        applicationResultId,
        claim.id,
        cohortMemberId,
        evaluation.recommendation,
        jsonValue(evaluation.escalationReasons, "escalationReasons"),
        recommendationChanged,
        evaluation.evaluatedAt,
        evaluation.evaluatorContractVersion,
      ],
    );

    for (const rule of evaluation.ruleResults) {
      await client.query(
        `INSERT INTO simulation_rule_results (
           id,
           simulation_run_id,
           application_result_id,
           candidate_rule_id,
           logical_rule_id,
           rule_version,
           rule_name_snapshot,
           rule_type_snapshot,
           target_field_snapshot,
           operator_snapshot,
           threshold_snapshot_json,
           evidence_snapshot,
           result_status,
           observed_value_json,
           explanation
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9,
           $10, $11::jsonb, $12, $13, $14::jsonb, $15
         )`,
        [
          randomUUID(),
          claim.id,
          applicationResultId,
          rule.candidateRuleId,
          rule.logicalRuleId,
          rule.ruleVersion,
          rule.ruleName,
          rule.ruleType,
          rule.targetField,
          rule.operator,
          rule.thresholdJson === null
            ? null
            : rule.thresholdJson,
          rule.evidencePassage,
          rule.status,
          jsonValue(rule.observedValue, "observedValue"),
          rule.explanation,
        ],
      );
    }

    const memberUpdate = await client.query(
      `UPDATE simulation_cohort_members
          SET member_status = 'COMPLETED',
              failure_code = NULL,
              failure_message = NULL
        WHERE id = $1
          AND simulation_run_id = $2
          AND member_status = 'PENDING'`,
      [cohortMemberId, claim.id],
    );

    if (memberUpdate.rowCount !== 1) {
      throw new Error("Cohort member completion update failed.");
    }

    // Recheck the fencing lease before allowing the transaction to commit.
    const finalLeaseCheck = await client.query(
      `SELECT id
         FROM simulation_runs
        WHERE id = $1
          AND status = 'RUNNING'
          AND lease_owner = $2
          AND lease_token = $3
          AND execution_attempt = $4
          AND lease_expires_at > clock_timestamp()`,
      [
        claim.id,
        claim.lease_owner,
        claim.lease_token,
        claim.execution_attempt,
      ],
    );

    if (finalLeaseCheck.rowCount !== 1) {
      throw new Error("SIMULATION_LEASE_LOST: lease expired before result commit.");
    }

    await client.query("COMMIT");

    return {
      applicationResultId,
      cohortMemberId,
      alreadyPersisted: false,
    };
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the original transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}