-- Policy Change Impact Lab persistence.
-- Applied by run-policy-change-impact-migration.ts inside one transaction.
-- This migration creates simulation-owned tables only.

CREATE TABLE simulation_runs (
  id TEXT PRIMARY KEY,
  created_by TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'QUEUED'
    CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED')),
  request_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  cohort_definition_json JSONB NOT NULL,
  cohort_count INTEGER NOT NULL CHECK (cohort_count > 0),
  candidate_policy_snapshot_json JSONB NOT NULL,
  candidate_hash TEXT NOT NULL,
  manifest_hash TEXT NOT NULL,
  evaluator_version TEXT NOT NULL,
  input_schema_version TEXT NOT NULL,
  execution_attempt INTEGER NOT NULL DEFAULT 0 CHECK (execution_attempt >= 0),
  lease_owner TEXT,
  lease_token BIGINT NOT NULL DEFAULT 0 CHECK (lease_token >= 0),
  lease_expires_at TIMESTAMPTZ,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  metrics_json JSONB,
  last_error_code TEXT,
  last_error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT simulation_runs_actor_request_key UNIQUE (created_by, request_key),
  CONSTRAINT simulation_runs_terminal_timestamp_check CHECK (
    (status IN ('QUEUED', 'RUNNING') AND completed_at IS NULL)
    OR (status IN ('COMPLETED', 'PARTIAL', 'FAILED') AND completed_at IS NOT NULL)
  ),
  CONSTRAINT simulation_runs_lease_check CHECK (
    (lease_owner IS NULL AND lease_expires_at IS NULL)
    OR (lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
  )
);

CREATE INDEX idx_simulation_runs_status_created
  ON simulation_runs(status, created_at);
CREATE INDEX idx_simulation_runs_lease_expiry
  ON simulation_runs(lease_expires_at)
  WHERE status = 'RUNNING';

CREATE TABLE simulation_cohort_members (
  id TEXT PRIMARY KEY,
  simulation_run_id TEXT NOT NULL REFERENCES simulation_runs(id) ON DELETE RESTRICT,
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  source_case_id TEXT NOT NULL REFERENCES cases(id) ON DELETE RESTRICT,
  source_decision_id TEXT REFERENCES decisions(id) ON DELETE RESTRICT,
  baseline_policy_version_id TEXT NOT NULL,
  baseline_recommendation TEXT
    CHECK (baseline_recommendation IN ('APPROVED', 'DENIED', 'ESCALATED')),
  applicant_data_snapshot_json JSONB NOT NULL,
  baseline_results_snapshot_json JSONB,
  baseline_policy_snapshot_json JSONB,
  input_hash TEXT NOT NULL,
  baseline_hash TEXT,
  source_version_marker TEXT,
  member_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (member_status IN ('PENDING', 'COMPLETED', 'FAILED')),
  failure_code TEXT,
  failure_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT simulation_cohort_members_run_case_unique
    UNIQUE (simulation_run_id, source_case_id),
  CONSTRAINT simulation_cohort_members_run_ordinal_unique
    UNIQUE (simulation_run_id, ordinal),
  CONSTRAINT simulation_cohort_members_id_run_unique
    UNIQUE (id, simulation_run_id),
  CONSTRAINT simulation_cohort_members_failure_check CHECK (
    (member_status = 'FAILED' AND failure_code IS NOT NULL)
    OR (member_status <> 'FAILED')
  )
);

CREATE INDEX idx_simulation_cohort_members_run_ordinal
  ON simulation_cohort_members(simulation_run_id, ordinal);
CREATE INDEX idx_simulation_cohort_members_run_status
  ON simulation_cohort_members(simulation_run_id, member_status);

CREATE TABLE simulation_application_results (
  id TEXT PRIMARY KEY,
  simulation_run_id TEXT NOT NULL REFERENCES simulation_runs(id) ON DELETE RESTRICT,
  cohort_member_id TEXT NOT NULL,
  execution_status TEXT NOT NULL CHECK (execution_status IN ('COMPLETED', 'FAILED')),
  simulated_recommendation TEXT
    CHECK (simulated_recommendation IN ('APPROVED', 'DENIED', 'ESCALATED')),
  escalation_reasons_json JSONB,
  recommendation_changed BOOLEAN,
  evaluated_at TIMESTAMPTZ,
  evaluator_version TEXT NOT NULL,
  error_code TEXT,
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT simulation_application_results_member_unique UNIQUE (cohort_member_id),
  CONSTRAINT simulation_application_results_id_run_unique UNIQUE (id, simulation_run_id),
  CONSTRAINT simulation_application_results_member_run_fk
    FOREIGN KEY (cohort_member_id, simulation_run_id)
    REFERENCES simulation_cohort_members(id, simulation_run_id) ON DELETE RESTRICT,
  CONSTRAINT simulation_application_results_outcome_check CHECK (
    (execution_status = 'COMPLETED'
      AND simulated_recommendation IS NOT NULL
      AND evaluated_at IS NOT NULL
      AND error_code IS NULL)
    OR
    (execution_status = 'FAILED'
      AND simulated_recommendation IS NULL
      AND recommendation_changed IS NULL
      AND error_code IS NOT NULL)
  )
);

CREATE INDEX idx_simulation_application_results_run_status
  ON simulation_application_results(simulation_run_id, execution_status);

CREATE TABLE simulation_rule_results (
  id TEXT PRIMARY KEY,
  simulation_run_id TEXT NOT NULL,
  application_result_id TEXT NOT NULL,
  candidate_rule_id TEXT NOT NULL,
  logical_rule_id TEXT NOT NULL,
  rule_version INTEGER NOT NULL CHECK (rule_version > 0),
  rule_name_snapshot TEXT NOT NULL,
  rule_type_snapshot TEXT NOT NULL,
  target_field_snapshot TEXT NOT NULL,
  operator_snapshot TEXT NOT NULL,
  threshold_snapshot_json JSONB,
  evidence_snapshot TEXT NOT NULL,
  result_status TEXT NOT NULL
    CHECK (result_status IN ('PASS', 'FAIL', 'MISSING_INFO')),
  observed_value_json JSONB,
  explanation TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT simulation_rule_results_application_rule_unique
    UNIQUE (application_result_id, candidate_rule_id),
  CONSTRAINT simulation_rule_results_application_run_fk
    FOREIGN KEY (application_result_id, simulation_run_id)
    REFERENCES simulation_application_results(id, simulation_run_id) ON DELETE RESTRICT
);

CREATE INDEX idx_simulation_rule_results_run_logical_rule
  ON simulation_rule_results(simulation_run_id, logical_rule_id, rule_version);

CREATE TABLE simulation_audit_events (
  id TEXT PRIMARY KEY,
  simulation_run_id TEXT NOT NULL REFERENCES simulation_runs(id) ON DELETE RESTRICT,
  actor_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('USER', 'SYSTEM')),
  event_type TEXT NOT NULL CHECK (event_type IN (
    'SIMULATION_REQUESTED',
    'COHORT_FROZEN',
    'EXECUTION_STARTED',
    'EXECUTION_RECLAIMED',
    'MEMBER_FAILED',
    'SIMULATION_COMPLETED',
    'SIMULATION_PARTIAL',
    'SIMULATION_FAILED',
    'RECONCILIATION_FAILED'
  )),
  summary TEXT NOT NULL,
  details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT simulation_audit_events_actor_check CHECK (
    (actor_type = 'USER' AND actor_id IS NOT NULL)
    OR (actor_type = 'SYSTEM' AND actor_id IS NULL)
  )
);

CREATE INDEX idx_simulation_audit_events_run_created
  ON simulation_audit_events(simulation_run_id, created_at);
