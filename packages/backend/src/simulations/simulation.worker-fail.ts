import { randomUUID } from "node:crypto";
import { pool } from "../db/postgres.js";
import type { ClaimedSimulationRun } from "./simulation.worker-claim.js";

export interface FailedSimulationMemberResult {
  applicationResultId: string;
  cohortMemberId: string;
  alreadyPersisted: boolean;
}

export async function persistFailedSimulationMember(
  claim: ClaimedSimulationRun,
  cohortMemberId: string,
  errorCode: string,
  errorMessage: string,
): Promise<FailedSimulationMemberResult> {
  if (!claim?.id || !claim.lease_owner || !claim.lease_token) {
    throw new Error("A valid simulation run claim is required.");
  }
  if (!cohortMemberId.trim()) throw new Error("cohortMemberId is required.");
  if (!errorCode.trim()) throw new Error("errorCode is required.");
  if (!errorMessage.trim()) throw new Error("errorMessage is required.");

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
      [claim.id, claim.lease_owner, claim.lease_token, claim.execution_attempt],
    );

    if (activeRun.rowCount !== 1) {
      throw new Error("SIMULATION_LEASE_LOST: run claim is expired or fenced.");
    }

    const memberResult = await client.query<{
      id: string;
      member_status: string;
    }>(
      `SELECT id, member_status
         FROM simulation_cohort_members
        WHERE id = $1 AND simulation_run_id = $2
        FOR UPDATE`,
      [cohortMemberId, claim.id],
    );

    if (memberResult.rowCount !== 1) {
      throw new Error("Simulation cohort member does not belong to the claimed run.");
    }

    const member = memberResult.rows[0]!;

    if (member.member_status === "FAILED") {
      const existing = await client.query<{ id: string }>(
        `SELECT id
           FROM simulation_application_results
          WHERE cohort_member_id = $1
            AND simulation_run_id = $2
            AND execution_status = 'FAILED'`,
        [cohortMemberId, claim.id],
      );

      if (existing.rowCount !== 1) {
        throw new Error("Failed cohort member has no matching persisted result.");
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

    const applicationResultId = randomUUID();

    await client.query(
      `INSERT INTO simulation_application_results (
         id, simulation_run_id, cohort_member_id, execution_status,
         simulated_recommendation, recommendation_changed,
         evaluated_at, evaluator_version, error_code, error_message
       )
       VALUES ($1, $2, $3, 'FAILED', NULL, NULL, NULL, $4, $5, $6)`,
      [
        applicationResultId,
        claim.id,
        cohortMemberId,
        claim.evaluator_version,
        errorCode,
        errorMessage,
      ],
    );

    const memberUpdate = await client.query(
      `UPDATE simulation_cohort_members
          SET member_status = 'FAILED',
              failure_code = $3,
              failure_message = $4
        WHERE id = $1
          AND simulation_run_id = $2
          AND member_status = 'PENDING'`,
      [cohortMemberId, claim.id, errorCode, errorMessage],
    );

    if (memberUpdate.rowCount !== 1) {
      throw new Error("Cohort member failure update failed.");
    }

    await client.query(
      `INSERT INTO simulation_audit_events (
         id, simulation_run_id, actor_id, actor_type,
         event_type, summary, details_json
       )
       VALUES ($1, $2, NULL, 'SYSTEM', 'MEMBER_FAILED', $3, $4::jsonb)`,
      [
        randomUUID(),
        claim.id,
        "Simulation cohort member failed",
        JSON.stringify({
          cohortMemberId,
          errorCode,
          executionAttempt: claim.execution_attempt,
          leaseToken: claim.lease_token,
        }),
      ],
    );

    const finalLeaseCheck = await client.query(
      `SELECT id
         FROM simulation_runs
        WHERE id = $1
          AND status = 'RUNNING'
          AND lease_owner = $2
          AND lease_token = $3
          AND execution_attempt = $4
          AND lease_expires_at > clock_timestamp()`,
      [claim.id, claim.lease_owner, claim.lease_token, claim.execution_attempt],
    );

    if (finalLeaseCheck.rowCount !== 1) {
      throw new Error("SIMULATION_LEASE_LOST: lease expired before failure commit.");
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