
-- BEAST System 3.0
-- Phase 7: Persistent Decision Ledger
-- Migration: 002_create_decision_ledger.sql
--
-- Creates durable decision records and related audit events.
-- Apply this migration through the project's controlled database
-- migration process. Do not run against production without a backup
-- and an approved deployment plan.

BEGIN;

-- ============================================================
-- 1. DECISION RECORDS
-- ============================================================

CREATE TABLE IF NOT EXISTS decision_records (
    id TEXT PRIMARY KEY,

    title TEXT NOT NULL,
    description TEXT NOT NULL,

    category TEXT NOT NULL CHECK (
        category IN (
            'administrative_operations',
            'program_coordination',
            'resource_allocation',
            'compliance_risk',
            'financial_review',
            'personnel_administration',
            'technology_operations',
            'governance',
            'legal_regulatory',
            'emergency_coordination'
        )
    ),

    priority TEXT NOT NULL CHECK (
        priority IN ('critical', 'high', 'medium', 'low')
    ),

    status TEXT NOT NULL CHECK (
        status IN (
            'received',
            'under_review',
            'evidence_required',
            'recommendation_ready',
            'awaiting_authorization',
            'approved',
            'rejected',
            'returned',
            'closed'
        )
    ),

    requested_by TEXT NOT NULL,
    requested_at TIMESTAMPTZ NOT NULL,

    evidence JSONB NOT NULL DEFAULT '[]'::JSONB,
    risks JSONB NOT NULL DEFAULT '[]'::JSONB,
    recommendation JSONB NULL,
    authorization JSONB NOT NULL DEFAULT '{}'::JSONB,

    assigned_to TEXT NULL,
    due_at TIMESTAMPTZ NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT decision_records_title_not_empty
        CHECK (length(trim(title)) > 0),

    CONSTRAINT decision_records_requester_not_empty
        CHECK (length(trim(requested_by)) > 0),

    CONSTRAINT decision_records_evidence_array
        CHECK (jsonb_typeof(evidence) = 'array'),

    CONSTRAINT decision_records_risks_array
        CHECK (jsonb_typeof(risks) = 'array'),

    CONSTRAINT decision_records_authorization_object
        CHECK (jsonb_typeof(authorization) = 'object'),

    CONSTRAINT decision_records_recommendation_object
        CHECK (
            recommendation IS NULL
            OR jsonb_typeof(recommendation) = 'object'
        )
);

-- ============================================================
-- 2. DECISION AUDIT EVENTS
-- ============================================================

CREATE TABLE IF NOT EXISTS decision_audit_events (
    id TEXT PRIMARY KEY,

    decision_id TEXT NOT NULL,

    event_type TEXT NOT NULL,
    actor_id TEXT NOT NULL,

    occurred_at TIMESTAMPTZ NOT NULL,

    details JSONB NOT NULL DEFAULT '{}'::JSONB,

    CONSTRAINT decision_audit_event_type_not_empty
        CHECK (length(trim(event_type)) > 0),

    CONSTRAINT decision_audit_actor_not_empty
        CHECK (length(trim(actor_id)) > 0),

    CONSTRAINT decision_audit_details_object
        CHECK (jsonb_typeof(details) = 'object'),

    CONSTRAINT decision_audit_decision_fk
        FOREIGN KEY (decision_id)
        REFERENCES decision_records(id)
        ON DELETE RESTRICT
);

-- ============================================================
-- 3. DECISION RECORD INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_decision_records_status
    ON decision_records(status);

CREATE INDEX IF NOT EXISTS idx_decision_records_priority
    ON decision_records(priority);

CREATE INDEX IF NOT EXISTS idx_decision_records_category
    ON decision_records(category);

CREATE INDEX IF NOT EXISTS idx_decision_records_requested_by
    ON decision_records(requested_by);

CREATE INDEX IF NOT EXISTS idx_decision_records_assigned_to
    ON decision_records(assigned_to);

CREATE INDEX IF NOT EXISTS idx_decision_records_requested_at
    ON decision_records(requested_at DESC);

CREATE INDEX IF NOT EXISTS idx_decision_records_due_at
    ON decision_records(due_at)
    WHERE due_at IS NOT NULL;

-- ============================================================
-- 4. AUDIT EVENT INDEXES
-- ============================================================

CREATE INDEX IF NOT EXISTS idx_decision_audit_decision_id
    ON decision_audit_events(decision_id);

CREATE INDEX IF NOT EXISTS idx_decision_audit_occurred_at
    ON decision_audit_events(occurred_at DESC);

CREATE INDEX IF NOT EXISTS idx_decision_audit_actor_id
    ON decision_audit_events(actor_id);

CREATE INDEX IF NOT EXISTS idx_decision_audit_event_type
    ON decision_audit_events(event_type);

-- Supports chronological audit retrieval for a decision.
CREATE INDEX IF NOT EXISTS idx_decision_audit_decision_time
    ON decision_audit_events(decision_id, occurred_at ASC);

COMMIT;

-- ============================================================
-- SECURITY AND OPERATING NOTES
-- ============================================================
--
-- 1. ON DELETE RESTRICT prevents deleting a decision while
--    associated audit events exist.
--
-- 2. This schema does not, by itself, make audit events
--    immutable or tamper-proof.
--
-- 3. Production deployments should use separate database roles:
--      - application role for authorized decision operations
--      - restricted audit-writing role
--      - read-only audit review role
--      - migration role for schema changes
--
-- 4. Restrict UPDATE and DELETE permissions on audit events.
--    Consider triggers, external audit replication, and
--    cryptographic integrity verification as additional controls.
--
-- 5. Enforce access controls at the application and database
--    layers. Do not treat a stored approval status as proof
--    that an authorized human actually approved a decision.
--
-- 6. Validate JSONB records against the application's
--    DecisionRecord and DecisionAuditEvent schemas before
--    accepting or returning them.
--
-- 7. Establish retention, backup, recovery, and privacy policies
--    before storing real organizational or resident information.
