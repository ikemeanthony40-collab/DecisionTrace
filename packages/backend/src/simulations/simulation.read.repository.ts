import { pool } from "../db/postgres.js";

export async function listSimulationRuns() {
  const result = await pool.query(`
    SELECT
      r.id,
      r.created_by,
      r.status,
      r.cohort_count,
      r.evaluator_version,
      r.input_schema_version,
      r.candidate_hash,
      r.manifest_hash,
      r.metrics_json,
      r.last_error_code,
      r.last_error_message,
      r.started_at,
      r.completed_at,
      r.created_at,
      r.updated_at,
      (
        SELECT COUNT(*)::int
        FROM simulation_cohort_members m
        WHERE m.simulation_run_id = r.id
      ) AS member_count,
      (
        SELECT COUNT(*)::int
        FROM simulation_cohort_members m
        WHERE m.simulation_run_id = r.id
          AND m.member_status = 'COMPLETED'
      ) AS completed_count,
      (
        SELECT COUNT(*)::int
        FROM simulation_cohort_members m
        WHERE m.simulation_run_id = r.id
          AND m.member_status = 'FAILED'
      ) AS failed_count,
      (
        SELECT COUNT(*)::int
        FROM simulation_cohort_members m
        WHERE m.simulation_run_id = r.id
          AND m.member_status = 'PENDING'
      ) AS pending_count
    FROM simulation_runs r
    ORDER BY r.created_at DESC, r.id DESC
  `);

  return result.rows;
}

export async function getSimulationRun(runId: string) {
  const result = await pool.query(
    `
      SELECT
        id,
        created_by,
        status,
        request_hash,
        cohort_definition_json,
        cohort_count,
        candidate_policy_snapshot_json,
        candidate_hash,
        manifest_hash,
        evaluator_version,
        input_schema_version,
        execution_attempt,
        started_at,
        completed_at,
        metrics_json,
        last_error_code,
        last_error_message,
        created_at,
        updated_at,
        (
          SELECT COUNT(*)::int
          FROM simulation_cohort_members m
          WHERE m.simulation_run_id = simulation_runs.id
        ) AS member_count,
        (
          SELECT COUNT(*)::int
          FROM simulation_cohort_members m
          WHERE m.simulation_run_id = simulation_runs.id
            AND m.member_status = 'COMPLETED'
        ) AS completed_count,
        (
          SELECT COUNT(*)::int
          FROM simulation_cohort_members m
          WHERE m.simulation_run_id = simulation_runs.id
            AND m.member_status = 'FAILED'
        ) AS failed_count,
        (
          SELECT COUNT(*)::int
          FROM simulation_cohort_members m
          WHERE m.simulation_run_id = simulation_runs.id
            AND m.member_status = 'PENDING'
        ) AS pending_count
      FROM simulation_runs
      WHERE id = $1
    `,
    [runId],
  );

  return result.rows[0] ?? null;
}

export async function listSimulationRunMembers(runId: string) {
  const result = await pool.query(
    `
      SELECT
        m.id,
        m.ordinal,
        m.source_case_id,
        m.source_decision_id,
        m.baseline_policy_version_id,
        m.baseline_recommendation,
        m.member_status,
        m.failure_code,
        m.failure_message,
        m.created_at,
        ar.id AS application_result_id,
        ar.execution_status,
        ar.simulated_recommendation,
        ar.escalation_reasons_json,
        ar.recommendation_changed,
        ar.evaluated_at,
        ar.evaluator_version AS result_evaluator_version,
        ar.error_code AS result_error_code,
        ar.error_message AS result_error_message,
        COALESCE(rule_data.rule_results, '[]'::jsonb) AS rule_results
      FROM simulation_cohort_members m
      LEFT JOIN simulation_application_results ar
        ON ar.cohort_member_id = m.id
       AND ar.simulation_run_id = m.simulation_run_id
      LEFT JOIN LATERAL (
        SELECT jsonb_agg(
          jsonb_build_object(
            'id', rr.id,
            'candidateRuleId', rr.candidate_rule_id,
            'logicalRuleId', rr.logical_rule_id,
            'ruleVersion', rr.rule_version,
            'ruleName', rr.rule_name_snapshot,
            'ruleType', rr.rule_type_snapshot,
            'targetField', rr.target_field_snapshot,
            'operator', rr.operator_snapshot,
            'threshold', rr.threshold_snapshot_json,
            'evidence', rr.evidence_snapshot,
            'status', rr.result_status,
            'observedValue', rr.observed_value_json,
            'explanation', rr.explanation
          )
          ORDER BY rr.logical_rule_id, rr.rule_version, rr.candidate_rule_id
        ) AS rule_results
        FROM simulation_rule_results rr
        WHERE rr.application_result_id = ar.id
          AND rr.simulation_run_id = m.simulation_run_id
      ) rule_data ON TRUE
      WHERE m.simulation_run_id = $1
      ORDER BY m.ordinal ASC
    `,
    [runId],
  );

  return result.rows;
}

export async function listSimulationRunAudit(runId: string) {
  const result = await pool.query(
    `
      SELECT
        id,
        actor_id,
        actor_type,
        event_type,
        summary,
        details_json,
        created_at
      FROM simulation_audit_events
      WHERE simulation_run_id = $1
      ORDER BY created_at ASC, id ASC
    `,
    [runId],
  );

  return result.rows;
}