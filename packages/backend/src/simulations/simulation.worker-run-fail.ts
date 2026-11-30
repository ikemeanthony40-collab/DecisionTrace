import { randomUUID } from "node:crypto";
import { pool } from "../db/postgres.js";
import type { ClaimedSimulationRun } from "./simulation.worker-claim.js";

/**
 * Terminalizes a run after a confirmed run-level integrity failure.
 * The active lease fences this write. No production tables are modified.
 */
export async function failSimulationRun(
  claim: ClaimedSimulationRun,
  errorCode: string,
  errorMessage: string,
): Promise<void> {
  if (!claim?.id || !claim.lease_owner || !claim.lease_token) {
    throw new Error("A valid simulation run claim is required.");
  }
  if (!errorCode.trim() || !errorMessage.trim()) {
    throw new Error("Run failure code and message are required.");
  }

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
      throw new Error("SIMULATION_LEASE_LOST: run failure could not be committed.");
    }

    const update = await client.query(
      `UPDATE simulation_runs
          SET status = 'FAILED',
              completed_at = clock_timestamp(),
              last_error_code = $5,
              last_error_message = $6,
              lease_owner = NULL,
              lease_expires_at = NULL,
              updated_at = clock_timestamp()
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
        errorCode,
        errorMessage,
      ],
    );

    if (update.rowCount !== 1) {
      throw new Error("SIMULATION_LEASE_LOST: run failure update was fenced.");
    }

    await client.query(
      `INSERT INTO simulation_audit_events (
         id, simulation_run_id, actor_id, actor_type,
         event_type, summary, details_json
       )
       VALUES ($1, $2, NULL, 'SYSTEM', 'SIMULATION_FAILED', $3, $4::jsonb)`,
      [
        randomUUID(),
        claim.id,
        "Simulation failed because its frozen run-level input was invalid",
        JSON.stringify({
          errorCode,
          executionAttempt: claim.execution_attempt,
          leaseToken: claim.lease_token,
        }),
      ],
    );

    await client.query("COMMIT");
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