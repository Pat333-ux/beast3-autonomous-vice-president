
-- ============================================================
-- BEAST 3.0 AUTONOMOUS VICE PRESIDENT
-- PostgreSQL Database Schema
-- Version: 1.0.0
-- ============================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------
-- 1. EXECUTIVE IDENTITIES
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS executive_identities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    external_identity_id VARCHAR(150) NOT NULL UNIQUE,
    display_name VARCHAR(200) NOT NULL,
    executive_role VARCHAR(100) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    identity_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT executive_status_check
      CHECK (status IN (
        'PENDING',
        'ACTIVE',
        'SUSPENDED',
        'REVOKED'
      ))
);

-- ------------------------------------------------------------
-- 2. GOVERNANCE POLICIES
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS governance_policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_code VARCHAR(100) NOT NULL,
    policy_name VARCHAR(200) NOT NULL,
    version VARCHAR(50) NOT NULL,
    policy_document JSONB NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
    effective_at TIMESTAMPTZ,
    created_by UUID REFERENCES executive_identities(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (policy_code, version),

    CONSTRAINT governance_policy_status_check
      CHECK (status IN ('DRAFT', 'ACTIVE', 'RETIRED'))
);

CREATE INDEX IF NOT EXISTS idx_governance_policy_status
ON governance_policies(status);

-- ------------------------------------------------------------
-- 3. DELEGATED AUTHORITY
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS authority_delegations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    delegator_id UUID NOT NULL REFERENCES executive_identities(id),
    delegate_id UUID NOT NULL REFERENCES executive_identities(id),
    delegation_scope JSONB NOT NULL,
    authorization_reference VARCHAR(200),
    authorization_verified BOOLEAN NOT NULL DEFAULT FALSE,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    effective_at TIMESTAMPTZ NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT delegation_expiration_check
      CHECK (expires_at > effective_at),

    CONSTRAINT delegation_status_check
      CHECK (status IN (
        'PENDING',
        'ACTIVE',
        'SUSPENDED',
        'REVOKED',
        'EXPIRED'
      ))
);

CREATE INDEX IF NOT EXISTS idx_delegations_delegate
ON authority_delegations(delegate_id, status);

CREATE INDEX IF NOT EXISTS idx_delegations_expiration
ON authority_delegations(expires_at);

-- ------------------------------------------------------------
-- 4. OPERATIONAL TASKS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS operational_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_code VARCHAR(120) UNIQUE NOT NULL,
    task_name VARCHAR(250) NOT NULL,
    description TEXT,
    assigned_to UUID REFERENCES executive_identities(id),
    priority VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    requires_human_approval BOOLEAN NOT NULL DEFAULT TRUE,
    approval_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ,

    CONSTRAINT task_priority_check
      CHECK (priority IN (
        'LOW',
        'NORMAL',
        'HIGH',
        'URGENT'
      )),

    CONSTRAINT task_status_check
      CHECK (status IN (
        'PENDING',
        'QUEUED',
        'IN_PROGRESS',
        'BLOCKED',
        'COMPLETED',
        'FAILED',
        'CANCELLED'
      ))
);

CREATE INDEX IF NOT EXISTS idx_tasks_status
ON operational_tasks(status, priority);

CREATE INDEX IF NOT EXISTS idx_tasks_created
ON operational_tasks(created_at DESC);

-- ------------------------------------------------------------
-- 5. APPROVAL REQUESTS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS approval_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_code VARCHAR(120) NOT NULL UNIQUE,
    requester_id UUID REFERENCES executive_identities(id),
    action_type VARCHAR(120) NOT NULL,
    action_description TEXT NOT NULL,
    risk_level VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'PENDING',
    human_approval_required BOOLEAN NOT NULL DEFAULT TRUE,
    approved_by UUID REFERENCES executive_identities(id),
    authorization_reference VARCHAR(200),
    authorization_verified BOOLEAN NOT NULL DEFAULT FALSE,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,

    CONSTRAINT approval_risk_check
      CHECK (risk_level IN (
        'LOW',
        'MEDIUM',
        'HIGH',
        'CRITICAL'
      )),

    CONSTRAINT approval_status_check
      CHECK (status IN (
        'PENDING',
        'APPROVED',
        'REJECTED',
        'EXPIRED',
        'REVOKED'
      ))
);

CREATE INDEX IF NOT EXISTS idx_approval_status
ON approval_requests(status, requested_at);

-- Add the task approval relationship after both tables exist.
ALTER TABLE operational_tasks
ADD CONSTRAINT fk_task_approval
FOREIGN KEY (approval_id)
REFERENCES approval_requests(id);

-- ------------------------------------------------------------
-- 6. APPROVAL DECISION HISTORY
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS approval_decisions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    approval_id UUID NOT NULL REFERENCES approval_requests(id),
    reviewer_id UUID NOT NULL REFERENCES executive_identities(id),
    decision VARCHAR(20) NOT NULL,
    decision_reason TEXT,
    signed_authorization_reference VARCHAR(200),
    signature_verified BOOLEAN NOT NULL DEFAULT FALSE,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT approval_decision_check
      CHECK (decision IN ('APPROVE', 'REJECT'))
);

CREATE INDEX IF NOT EXISTS idx_approval_decisions_request
ON approval_decisions(approval_id, decided_at);

-- ------------------------------------------------------------
-- 7. OPERATIONAL INCIDENTS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS operational_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_code VARCHAR(120) NOT NULL UNIQUE,
    title VARCHAR(250) NOT NULL,
    description TEXT,
    severity VARCHAR(20) NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN',
    assigned_to UUID REFERENCES executive_identities(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,

    CONSTRAINT incident_severity_check
      CHECK (severity IN (
        'LOW',
        'MEDIUM',
        'HIGH',
        'CRITICAL'
      )),

    CONSTRAINT incident_status_check
      CHECK (status IN (
        'OPEN',
        'INVESTIGATING',
        'CONTAINED',
        'RESOLVED',
        'CLOSED'
      ))
);

CREATE INDEX IF NOT EXISTS idx_incidents_status
ON operational_incidents(status, severity);

-- ------------------------------------------------------------
-- 8. AUDIT EVENTS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS audit_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_type VARCHAR(150) NOT NULL,
    actor_id UUID REFERENCES executive_identities(id),
    resource_type VARCHAR(120) NOT NULL,
    resource_id VARCHAR(200),
    outcome VARCHAR(50) NOT NULL,
    event_data JSONB NOT NULL DEFAULT '{}'::JSONB,
    previous_hash CHAR(64),
    record_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_created
ON audit_events(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_actor
ON audit_events(actor_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_resource
ON audit_events(resource_type, resource_id);

-- ------------------------------------------------------------
-- 9. AUDIT CHECKPOINTS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS audit_checkpoints (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sequence_number BIGINT NOT NULL UNIQUE,
    last_event_id UUID REFERENCES audit_events(id),
    checkpoint_hash CHAR(64) NOT NULL,
    signature TEXT,
    signing_key_id VARCHAR(150),
    externally_timestamped BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 10. SYSTEM CONFIGURATION VERSIONS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS configuration_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    configuration_name VARCHAR(150) NOT NULL,
    version VARCHAR(50) NOT NULL,
    configuration JSONB NOT NULL,
    configuration_hash CHAR(64) NOT NULL,
    approved_by UUID REFERENCES executive_identities(id),
    approval_reference VARCHAR(200),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    UNIQUE (configuration_name, version)
);

-- ------------------------------------------------------------
-- 11. IDEMPOTENCY RECORDS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS idempotency_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    idempotency_key VARCHAR(200) NOT NULL UNIQUE,
    request_hash CHAR(64) NOT NULL,
    response_status INTEGER,
    response_body JSONB,
    state VARCHAR(20) NOT NULL DEFAULT 'PROCESSING',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,

    CONSTRAINT idempotency_state_check
      CHECK (state IN (
        'PROCESSING',
        'COMPLETED',
        'FAILED'
      ))
);

CREATE INDEX IF NOT EXISTS idx_idempotency_expiration
ON idempotency_records(expires_at);

-- ------------------------------------------------------------
-- 12. DATABASE BACKUP RECORDS
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS backup_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    backup_reference VARCHAR(250) NOT NULL UNIQUE,
    storage_location TEXT NOT NULL,
    checksum CHAR(64) NOT NULL,
    backup_size_bytes BIGINT NOT NULL,
    status VARCHAR(30) NOT NULL,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT backup_status_check
      CHECK (status IN (
        'CREATED',
        'VERIFIED',
        'FAILED',
        'RESTORED'
      )),

    CONSTRAINT backup_size_check
      CHECK (backup_size_bytes >= 0)
);

-- ------------------------------------------------------------
-- 13. UPDATED_AT MAINTENANCE
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_tasks_updated_at
ON operational_tasks;

CREATE TRIGGER trg_tasks_updated_at
BEFORE UPDATE ON operational_tasks
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_executive_updated_at
ON executive_identities;

CREATE TRIGGER trg_executive_updated_at
BEFORE UPDATE ON executive_identities
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

-- ------------------------------------------------------------
-- 14. AUDIT IMMUTABILITY
-- ------------------------------------------------------------

CREATE OR REPLACE FUNCTION prevent_audit_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION
      'Audit events are append-only and cannot be modified or deleted.';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_immutable
ON audit_events;

CREATE TRIGGER trg_audit_immutable
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW
EXECUTE FUNCTION prevent_audit_mutation();

COMMIT;

-- ============================================================
-- END OF INITIAL SCHEMA
-- ============================================================
