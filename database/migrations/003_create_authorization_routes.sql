
-- ============================================================
-- BEAST 3.0
-- Executive Vice President Engine
--
-- Phase 8 — Migration 003
-- Persistent Authorization Routes
--
-- Creates durable reviewer assignments and authorization
-- review records.
--
-- Authorization data is not proof of identity or authority.
-- Independent verification remains mandatory.
-- ============================================================

BEGIN;

CREATE TABLE IF NOT EXISTS authorization_routes (
    id TEXT PRIMARY KEY,

    decision_id TEXT NOT NULL,

    reviewers JSONB NOT NULL DEFAULT '[]'::jsonb,

    reviews JSONB NOT NULL DEFAULT '[]'::jsonb,

    status TEXT NOT NULL DEFAULT 'pending',

    required_approvals INTEGER NOT NULL,

    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT authorization_routes_status_check
        CHECK (
            status IN (
                'pending',
                'approved',
                'rejected',
                'returned',
                'cancelled'
            )
        ),

    CONSTRAINT authorization_routes_approval_count_check
        CHECK (required_approvals >= 1),

    CONSTRAINT authorization_routes_reviewers_array_check
        CHECK (jsonb_typeof(reviewers) = 'array'),

    CONSTRAINT authorization_routes_reviews_array_check
        CHECK (jsonb_typeof(reviews) = 'array'),

    CONSTRAINT authorization_routes_reviewers_not_empty_check
        CHECK (jsonb_array_length(reviewers) > 0)
);

-- Link authorization routes to their corresponding
-- decision records. Existing decision records must be
-- retained while authorization history references them.

ALTER TABLE authorization_routes
    ADD CONSTRAINT authorization_routes_decision_fk
    FOREIGN KEY (decision_id)
    REFERENCES decision_records(id)
    ON DELETE RESTRICT;

-- Efficient retrieval by decision.

CREATE INDEX IF NOT EXISTS
    idx_authorization_routes_decision_id
ON authorization_routes(decision_id);

-- Efficient retrieval by authorization status.

CREATE INDEX IF NOT EXISTS
    idx_authorization_routes_status
ON authorization_routes(status);

-- Efficient chronological retrieval.

CREATE INDEX IF NOT EXISTS
    idx_authorization_routes_created_at
ON authorization_routes(created_at DESC);

-- JSONB reviewer lookup support.

CREATE INDEX IF NOT EXISTS
    idx_authorization_routes_reviewers
ON authorization_routes
USING GIN(reviewers);

-- JSONB review history lookup support.

CREATE INDEX IF NOT EXISTS
    idx_authorization_routes_reviews
ON authorization_routes
USING GIN(reviews);

-- Prevent approval requirements from exceeding the
-- number of assigned reviewers.
--
-- This trigger checks the relationship at insert/update.
-- Application validation remains required.

CREATE OR REPLACE FUNCTION
    validate_authorization_route_reviewers()
RETURNS TRIGGER AS $$
BEGIN
    IF jsonb_array_length(NEW.reviewers)
       < NEW.required_approvals THEN

        RAISE EXCEPTION
            'Required approvals cannot exceed assigned reviewers.';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS
    authorization_route_reviewer_validation
ON authorization_routes;

CREATE TRIGGER
    authorization_route_reviewer_validation
BEFORE INSERT OR UPDATE OF reviewers, required_approvals
ON authorization_routes
FOR EACH ROW
EXECUTE FUNCTION
    validate_authorization_route_reviewers();

-- ============================================================
-- Security recommendations
-- ============================================================
--
-- Production database permissions should:
--
-- 1. Restrict UPDATE and DELETE privileges.
-- 2. Restrict access to reviewer identity information.
-- 3. Require authenticated application connections.
-- 4. Use dedicated database roles.
-- 5. Protect backups and recovery credentials.
-- 6. Record administrative database operations.
--
-- Authorization routes should not be treated as immutable
-- merely because they are stored in a database.
--
-- Migration execution should be performed by a controlled
-- deployment process using a migration-management role.

COMMIT;
