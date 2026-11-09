CREATE TABLE IF NOT EXISTS organisation_verification_records (
    id TEXT PRIMARY KEY,
    decision_id TEXT NOT NULL REFERENCES decisions(id) ON DELETE RESTRICT,
    reviewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    provider TEXT NOT NULL,
    country TEXT NOT NULL CHECK (char_length(country) = 2),
    organisation_name TEXT NOT NULL,
    registration_number TEXT,
    legal_form TEXT,
    status TEXT NOT NULL CHECK (
        status IN (
            'VERIFIED',
            'UNVERIFIED',
            'MISMATCH_DETECTED',
            'UNABLE_TO_VERIFY',
            'MANUAL_REVIEW_REQUIRED'
        )
    ),
    checked_at TEXT NOT NULL,
    evidence_summary TEXT NOT NULL,
    reason TEXT,
    matched_record_json TEXT,
    created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_org_verification_decision
    ON organisation_verification_records(decision_id);

CREATE INDEX IF NOT EXISTS idx_org_verification_reviewer
    ON organisation_verification_records(reviewer_id);

CREATE INDEX IF NOT EXISTS idx_org_verification_checked_at
    ON organisation_verification_records(checked_at);

ALTER TABLE audit_events
    DROP CONSTRAINT IF EXISTS audit_events_event_type_check;

ALTER TABLE audit_events
    ADD CONSTRAINT audit_events_event_type_check
    CHECK (
        event_type IN (
            'policy-ingested',
            'rule-created',
            'rule-validated',
            'rule-updated',
            'rule-retired',
            'case-submitted',
            'review-action-taken',
            'organisation-verification'
        )
    );
