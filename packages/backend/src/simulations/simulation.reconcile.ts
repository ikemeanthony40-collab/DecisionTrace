import { randomUUID } from "node:crypto";
import { pool } from "../db/postgres.js";
import type { ClaimedSimulationRun } from "./simulation.worker-claim.js";

export type ReconciledSimulationStatus =
  | "RUNNING"
  | "COMPLETED"
  | "PARTIAL"
  | "FAILED";

export interface SimulationReconciliationMetrics {
  total: number;
  completed: number;
  failed: number;
  pending: number;
  recommendationChangedCount: number;
  comparableBaselineCount: number;
  recommendationChangeRate: number | null;
  recommendations: {
    APPROVED: number;
    DENIED: number;
    ESCALATED: number;
  };
  ruleResults: {
    PASS: number;
    FAIL: number;
    MISSING_INFO: number;
  };
}

export interface SimulationReconciliationResult {
  runId: string;
  status: ReconciledSimulationStatus;
  finalized: boolean;
  metrics: SimulationReconciliationMetrics;
  integrityError?: string;
}

interface MemberCounts {
  total_members: number;
  completed_members: number;
  failed_members: number;
  pending_members: number;
  total_results: number;
  completed_results: number;
  failed_results: number;
  inconsistent_members: number;
}

const ZERO_METRICS: SimulationReconciliationMetrics = {
  total: 0,
  completed: 0,
  failed: 0,
  pending: 0,
  recommendationChangedCount: 0,
  comparableBaselineCount: 0,
  recommendationChangeRate: null,
  recommendations: {
    APPROVED: 0,
    DENIED: 0,
    ESCALATED: 0,
  },
  ruleResults: {
    PASS: 0,
    FAIL: 0,
    MISSING_INFO: 0,
  },
};

/**
 * Transaction D:
 * Reconciles persisted cohort and result rows, then atomically finalises
 * a terminal run and appends its audit event.
 *
 * Pending members keep the run RUNNING and retain its current lease.
 * No production decision, review, policy or audit tables are modified.
 */
export async function reconcileSimulationRun(
  claim: ClaimedSimulationRun,
): Promise<SimulationReconciliationResult> {
  if (!claim?.id || !claim.lease_owner || !claim.lease_token) {
    throw new Error("A valid simulation run claim is required.");
  }

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const activeRun = await client.query<{
      id: string;
      cohort_count: number;
    }>(
      `SELECT id, cohort_count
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

    const expectedCount = activeRun.rows[0]!.cohort_count;

    const countsResult = await client.query<MemberCounts>(
      `SELECT
         COUNT(m.id)::integer AS total_members,
         COUNT(m.id) FILTER (
           WHERE m.member_status = 'COMPLETED'
         )::integer AS completed_members,
         COUNT(m.id) FILTER (
           WHERE m.member_status = 'FAILED'
         )::integer AS failed_members,
         COUNT(m.id) FILTER (
           WHERE m.member_status = 'PENDING'
         )::integer AS pending_members,
         COUNT(ar.id)::integer AS total_results,
         COUNT(ar.id) FILTER (
           WHERE ar.execution_status = 'COMPLETED'
         )::integer AS completed_results,
         COUNT(ar.id) FILTER (
           WHERE ar.execution_status = 'FAILED'
         )::integer AS failed_results,
         COUNT(m.id) FILTER (
           WHERE
             (m.member_status = 'COMPLETED'
               AND ar.execution_status IS DISTINCT FROM 'COMPLETED')
             OR
             (m.member_status = 'FAILED'
               AND ar.execution_status IS DISTINCT FROM 'FAILED')
             OR
             (m.member_status = 'PENDING' AND ar.id IS NOT NULL)
         )::integer AS inconsistent_members
       FROM simulation_cohort_members m
       LEFT JOIN simulation_application_results ar
         ON ar.cohort_member_id = m.id
        AND ar.simulation_run_id = m.simulation_run_id
       WHERE m.simulation_run_id = $1`,
      [claim.id],
    );

    const counts = countsResult.rows[0]!;

    const total = Number(counts.total_members);
    const completed = Number(counts.completed_members);
    const failed = Number(counts.failed_members);
    const pending = Number(counts.pending_members);
    const totalResults = Number(counts.total_results);
    const completedResults = Number(counts.completed_results);
    const failedResults = Number(counts.failed_results);
    const inconsistentMembers = Number(counts.inconsistent_members);

    const integrityProblems: string[] = [];

    if (total !== expectedCount) {
      integrityProblems.push(
        `Frozen cohort count mismatch: expected ${expectedCount}, found ${total}.`,
      );
    }

    if (completed + failed + pending !== total) {
      integrityProblems.push("Member status counts do not equal the cohort count.");
    }

    if (totalResults !== completed + failed) {
      integrityProblems.push(
        `Application result count mismatch: expected ${completed + failed}, found ${totalResults}.`,
      );
    }

    if (completedResults !== completed || failedResults !== failed) {
      integrityProblems.push("Application result statuses do not match member statuses.");
    }

    if (inconsistentMembers !== 0) {
      integrityProblems.push(
        `${inconsistentMembers} cohort members have inconsistent result records.`,
      );
    }

    const metrics: SimulationReconciliationMetrics = {
      ...ZERO_METRICS,
      total,
      completed,
      failed,
      pending,
      recommendations: {
        APPROVED: 0,
        DENIED: 0,
        ESCALATED: 0,
      },
      ruleResults: {
        PASS: 0,
        FAIL: 0,
        MISSING_INFO: 0,
      },
    };

    if (integrityProblems.length > 0) {
      const integrityError = integrityProblems.join(" ");

      const failureMetrics = {
        ...metrics,
        integrity: "FAILED",
        integrityProblems,
      };

      const update = await client.query(
        `UPDATE simulation_runs
            SET status = 'FAILED',
                completed_at = clock_timestamp(),
                metrics_json = $5::jsonb,
                last_error_code = $6,
                last_error_message = $7,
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
          JSON.stringify(failureMetrics),
          "SIMULATION_RECONCILIATION_INTEGRITY_ERROR",
          integrityError,
        ],
      );

      if (update.rowCount !== 1) {
        throw new Error("SIMULATION_LEASE_LOST: reconciliation failure could not be committed.");
      }

      await client.query(
        `INSERT INTO simulation_audit_events (
           id, simulation_run_id, actor_id, actor_type,
           event_type, summary, details_json
         )
         VALUES ($1, $2, NULL, 'SYSTEM', 'RECONCILIATION_FAILED', $3, $4::jsonb)`,
        [
          randomUUID(),
          claim.id,
          "Simulation reconciliation detected inconsistent persisted records",
          JSON.stringify({
            expectedCount,
            observed: {
              total,
              completed,
              failed,
              pending,
              totalResults,
              completedResults,
              failedResults,
              inconsistentMembers,
            },
            integrityProblems,
          }),
        ],
      );

      await client.query("COMMIT");

      return {
        runId: claim.id,
        status: "FAILED",
        finalized: true,
        metrics,
        integrityError,
      };
    }

    const impactResult = await client.query<{
      comparable_baseline_count: number;
      recommendation_changed_count: number;
      approved_count: number;
      denied_count: number;
      escalated_count: number;
    }>(
      `SELECT
         COUNT(*) FILTER (
           WHERE recommendation_changed IS NOT NULL
         )::integer AS comparable_baseline_count,
         COUNT(*) FILTER (
           WHERE recommendation_changed IS TRUE
         )::integer AS recommendation_changed_count,
         COUNT(*) FILTER (
           WHERE simulated_recommendation = 'APPROVED'
         )::integer AS approved_count,
         COUNT(*) FILTER (
           WHERE simulated_recommendation = 'DENIED'
         )::integer AS denied_count,
         COUNT(*) FILTER (
           WHERE simulated_recommendation = 'ESCALATED'
         )::integer AS escalated_count
       FROM simulation_application_results
       WHERE simulation_run_id = $1
         AND execution_status = 'COMPLETED'`,
      [claim.id],
    );

    const impact = impactResult.rows[0]!;

    const comparable = Number(impact.comparable_baseline_count);
    const changed = Number(impact.recommendation_changed_count);

    const ruleResult = await client.query<{
      result_status: "PASS" | "FAIL" | "MISSING_INFO";
      result_count: number;
    }>(
      `SELECT result_status, COUNT(*)::integer AS result_count
         FROM simulation_rule_results
        WHERE simulation_run_id = $1
        GROUP BY result_status`,
      [claim.id],
    );

    metrics.recommendationChangedCount = changed;
    metrics.comparableBaselineCount = comparable;
    metrics.recommendationChangeRate =
      comparable === 0 ? null : changed / comparable;

    metrics.recommendations = {
      APPROVED: Number(impact.approved_count),
      DENIED: Number(impact.denied_count),
      ESCALATED: Number(impact.escalated_count),
    };

    for (const row of ruleResult.rows) {
      metrics.ruleResults[row.result_status] = Number(row.result_count);
    }

    // Some members are still pending. Keep the run and lease active.
    if (pending > 0) {
      const update = await client.query(
        `UPDATE simulation_runs
            SET metrics_json = $5::jsonb,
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
          JSON.stringify(metrics),
        ],
      );

      if (update.rowCount !== 1) {
        throw new Error("SIMULATION_LEASE_LOST: progress reconciliation could not be committed.");
      }

      await client.query("COMMIT");

      return {
        runId: claim.id,
        status: "RUNNING",
        finalized: false,
        metrics,
      };
    }

    let terminalStatus: "COMPLETED" | "PARTIAL" | "FAILED";
    let eventType: "SIMULATION_COMPLETED" | "SIMULATION_PARTIAL" | "SIMULATION_FAILED";
    let summary: string;

    if (completed === expectedCount && failed === 0) {
      terminalStatus = "COMPLETED";
      eventType = "SIMULATION_COMPLETED";
      summary = "Simulation completed successfully";
    } else if (completed > 0 && failed > 0 && completed + failed === expectedCount) {
      terminalStatus = "PARTIAL";
      eventType = "SIMULATION_PARTIAL";
      summary = "Simulation completed with partial member failures";
    } else if (completed === 0 && failed === expectedCount) {
      terminalStatus = "FAILED";
      eventType = "SIMULATION_FAILED";
      summary = "Simulation failed because all cohort members failed";
    } else {
      throw new Error("SIMULATION_RECONCILIATION_INVALID: no valid terminal status can be derived.");
    }

    const update = await client.query(
      `UPDATE simulation_runs
          SET status = $5,
              completed_at = clock_timestamp(),
              metrics_json = $6::jsonb,
              last_error_code = CASE WHEN $5 = 'FAILED'
                THEN 'SIMULATION_ALL_MEMBERS_FAILED' ELSE NULL END,
              last_error_message = CASE WHEN $5 = 'FAILED'
                THEN 'All frozen cohort members failed during simulation execution.' ELSE NULL END,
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
        terminalStatus,
        JSON.stringify(metrics),
      ],
    );

    if (update.rowCount !== 1) {
      throw new Error("SIMULATION_LEASE_LOST: terminal reconciliation could not be committed.");
    }

    await client.query(
      `INSERT INTO simulation_audit_events (
         id, simulation_run_id, actor_id, actor_type,
         event_type, summary, details_json
       )
       VALUES ($1, $2, NULL, 'SYSTEM', $3, $4, $5::jsonb)`,
      [
        randomUUID(),
        claim.id,
        eventType,
        summary,
        JSON.stringify({
          status: terminalStatus,
          metrics,
          executionAttempt: claim.execution_attempt,
          leaseToken: claim.lease_token,
        }),
      ],
    );

    await client.query("COMMIT");

    return {
      runId: claim.id,
      status: terminalStatus,
      finalized: true,
      metrics,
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