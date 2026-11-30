import { pool } from "../db/postgres.js";
import type { ClaimedSimulationRun } from "./simulation.worker-claim.js";

/**
 * Extends the active lease without changing its fencing generation.
 * Returns false when the claim is no longer valid.
 */
export async function renewSimulationLease(
  claim: ClaimedSimulationRun,
  leaseSeconds: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(leaseSeconds) || leaseSeconds <= 0) {
    throw new Error("leaseSeconds must be a positive integer.");
  }

  const result = await pool.query(
    `UPDATE simulation_runs
        SET lease_expires_at =
              clock_timestamp() + ($5 * INTERVAL '1 second'),
            updated_at = clock_timestamp()
      WHERE id = $1
        AND status = 'RUNNING'
        AND lease_owner = $2
        AND lease_token = $3
        AND execution_attempt = $4
        AND lease_expires_at > clock_timestamp()
      RETURNING id`,
    [claim.id, claim.lease_owner, claim.lease_token, claim.execution_attempt, leaseSeconds],
  );

  return result.rowCount === 1;
}