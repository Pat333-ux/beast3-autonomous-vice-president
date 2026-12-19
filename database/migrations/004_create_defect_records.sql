```sql
BEGIN;

CREATE TABLE IF NOT EXISTS defect_records (
    defect_id VARCHAR(150) PRIMARY KEY,

    title VARCHAR(300) NOT NULL,
    description TEXT NOT NULL,

    discovered_at TIMESTAMPTZ NOT NULL,
    repository VARCHAR(300) NOT NULL,
    commit_reference VARCHAR(200),

    affected_component VARCHAR(200) NOT NULL,
    affected_file TEXT,

    severity VARCHAR(20) NOT NULL
        CHECK (severity IN (
            'critical',
            'high',
            'moderate',
            'low'
        )),

    status VARCHAR(30) NOT NULL
        CHECK (status IN (
            'open',
            'triaged',
            'assigned',
            'approved',
            'in_progress',
            'ready_for_test',
            'verified',
            'closed',
            'reopened',
            'accepted_with_risk',
            'rejected'
        )),

    expected_behavior TEXT NOT NULL,
    observed_behavior TEXT NOT NULL,

    evidence JSONB NOT NULL DEFAULT '[]'::JSONB,
    remediation JSONB,
    verification JSONB NOT NULL DEFAULT
        '{"method":"not specified","result":"not_run","evidenceIds":[]}'::JSONB,

    reviewer VARCHAR(200),
    closed_at TIMESTAMPTZ,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT defect_evidence_is_array
        CHECK (jsonb_typeof(evidence) = 'array'),

    CONSTRAINT defect_remediation_is_object
        CHECK (
            remediation IS NULL
            OR jsonb_typeof(remediation) = 'object'
        ),

    CONSTRAINT defect_verification_is_object
        CHECK (jsonb_typeof(verification) = 'object'),

    CONSTRAINT defect_closed_status_has_timestamp
        CHECK (
            status <> 'closed'
            OR closed_at IS NOT NULL
        )
);

CREATE INDEX IF NOT EXISTS idx_defect_records_status
    ON defect_records (status);

CREATE INDEX IF NOT EXISTS idx_defect_records_severity
    ON defect_records (severity);

CREATE INDEX IF NOT EXISTS idx_defect_records_repository
    ON defect_records (repository);

CREATE INDEX IF NOT EXISTS idx_defect_records_created_at
    ON defect_records (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_defect_records_updated_at
    ON defect_records (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_defect_records_open_priority
    ON defect_records (severity, discovered_at DESC)
    WHERE status NOT IN ('closed', 'rejected');

DROP TRIGGER IF EXISTS trg_defect_records_updated_at
    ON defect_records;

CREATE TRIGGER trg_defect_records_updated_at
    BEFORE UPDATE ON defect_records
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

COMMIT;
```
