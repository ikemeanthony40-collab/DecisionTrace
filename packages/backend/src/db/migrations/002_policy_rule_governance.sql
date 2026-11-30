-- Policy rule governance: explicit rejection and reviewer accountability.
-- Apply only after reviewing the target database identity and obtaining approval.
BEGIN;

ALTER TABLE policy_rules
  DROP CONSTRAINT IF EXISTS policy_rules_status_check;
ALTER TABLE policy_rules
  ADD CONSTRAINT policy_rules_status_check
  CHECK (status IN ('extracted', 'validated', 'rejected', 'retired'));

ALTER TABLE decision_rule_snapshots
  DROP CONSTRAINT IF EXISTS decision_rule_snapshots_rule_status_check;
ALTER TABLE decision_rule_snapshots
  ADD CONSTRAINT decision_rule_snapshots_rule_status_check
  CHECK (rule_status IN ('extracted', 'validated', 'rejected', 'retired'));

ALTER TABLE audit_events
  DROP CONSTRAINT IF EXISTS audit_events_event_type_check;
ALTER TABLE audit_events
  ADD CONSTRAINT audit_events_event_type_check
  CHECK (event_type IN (
    'policy-ingested', 'rule-created', 'rule-validated', 'rule-rejected',
    'rule-updated', 'rule-retired', 'case-submitted', 'review-action-taken'
  ));

ALTER TABLE policy_rules
  ADD COLUMN IF NOT EXISTS validated_by TEXT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS validated_at TEXT,
  ADD COLUMN IF NOT EXISTS validation_reason TEXT,
  ADD COLUMN IF NOT EXISTS rejected_by TEXT REFERENCES users(id),
  ADD COLUMN IF NOT EXISTS rejected_at TEXT,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT;

ALTER TABLE policy_rules
  ADD CONSTRAINT policy_rules_review_metadata_check
  CHECK (
    (status <> 'rejected' OR (rejected_by IS NOT NULL AND rejected_at IS NOT NULL
         AND rejection_reason IS NOT NULL AND length(trim(rejection_reason)) >= 10))
  );

COMMIT;
