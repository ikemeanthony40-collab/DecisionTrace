import { randomUUID } from "node:crypto";
import { pool } from "../db/postgres.js";

export interface ClaimedSimulationRun {
  id: string;
  created_by: string;
  request_hash: string;
  status: "RUNNING";
  execution_attempt: number;
  lease_owner: string;
  lease_token: string;
  lease_expires_at: Date;
  cohort_count: number;
  candidate_policy_snapshot_json: unknown;
  candidate_hash: string;
  manifest_hash: string;
  evaluator_version: string;
  input_schema_version: string;
}

/** Atomically claims one queued run, or reclaims an expired running run.
 * The lease token is a fencing token: subsequent writes must present it.
 * No evaluation is performed and no production tables are modified.
 */
export async function claimSimulationRun(workerId: string, leaseSeconds: number): Promise<ClaimedSimulationRun | null> {
  if (!workerId.trim()) throw new Error("workerId is required");
  if (!Number.isSafeInteger(leaseSeconds) || leaseSeconds <= 0) throw new Error("leaseSeconds must be a positive integer");

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const selected = await client.query<{ id: string; status: "QUEUED" | "RUNNING"; created_by: string }>(
      `SELECT id, status, created_by
         FROM simulation_runs
        WHERE status = 'QUEUED'
           OR (status = 'RUNNING' AND lease_expires_at <= NOW())
        ORDER BY created_at DESC, id DESC
        LIMIT 1
        FOR UPDATE SKIP LOCKED`
    );
    if (selected.rowCount === 0) {
      await client.query("COMMIT");
      return null;
    }
    const run = selected.rows[0]!;
    // The migration defines lease_token as BIGINT; increment it as a fencing generation.
    const eventType = run.status === "QUEUED" ? "EXECUTION_STARTED" : "EXECUTION_RECLAIMED";
    const updated = await client.query<ClaimedSimulationRun>(
      `UPDATE simulation_runs
          SET status = 'RUNNING',
              execution_attempt = execution_attempt + 1,
              lease_owner = $2,
              lease_token = lease_token + 1,
              lease_expires_at = NOW() + ($3 * INTERVAL '1 second'),
              started_at = COALESCE(started_at, NOW()),
              updated_at = NOW()
        WHERE id = $1
        RETURNING id, created_by, request_hash, status, execution_attempt, lease_owner,
                  lease_token, lease_expires_at, cohort_count,
                  candidate_policy_snapshot_json, candidate_hash, manifest_hash,
                  evaluator_version, input_schema_version`,
      [run.id, workerId, leaseSeconds]
    );

    if (updated.rowCount !== 1 || updated.rows.length !== 1) {
      throw new Error("SIMULATION_CLAIM_FAILED: claim update did not return exactly one run.");
    }

    await client.query(
      `INSERT INTO simulation_audit_events (
         id, simulation_run_id, actor_id, actor_type, event_type, summary, details_json
       )
       VALUES ($1, $2, NULL, 'SYSTEM', $3, $4, $5::jsonb)`,
      [
        randomUUID(),
        run.id,
        eventType,
        eventType === "EXECUTION_STARTED"
          ? "Simulation execution started"
          : "Expired simulation execution lease reclaimed",
        JSON.stringify({
          workerId,
          leaseToken: updated.rows[0]!.lease_token,
          attempt: updated.rows[0]!.execution_attempt,
        }),
      ]
    );
    await client.query("COMMIT");
    return updated.rows[0]!;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve the original claim or transaction error.
    }
    throw error;
  } finally {
    client.release();
  }
}
