# Phase 9 — Database Schema and Migration Reconciliation

**Repository:** `beast3-autonomous-vice-president`  
**Phase:** 9 — Integration Reconciliation and Automated Build Verification  
**Document:** Database Schema and Migration Reconciliation  
**Status:** Architecture Standard — Database Verification Pending

---

## 1. Purpose

This document establishes the database reconciliation requirements for the BEAST 3.0 Autonomous Vice President system.

The objective is to ensure that:

- Executive decisions are persistently recorded.
- Authorization records are linked to the decisions they govern.
- Identity and delegated authority evidence can be verified.
- Audit records remain traceable.
- Database migrations execute in a controlled sequence.
- Failed operations do not leave inconsistent records.
- Concurrent executive actions cannot silently overwrite one another.

This document defines required verification and target behavior. It does not certify that the existing database has already met these requirements.

---

## 2. Database Architecture Objectives

The database must provide five essential capabilities.

### 2.1 Persistent decision records

Every executive decision requiring persistence must have a stable identifier, current status, creation timestamp, and revision number.

### 2.2 Persistent authorization records

Authorization records must identify:

- The decision being authorized.
- The requesting principal.
- The reviewing principal.
- The authority basis.
- The authorization outcome.
- The applicable policy version.
- The time of the authorization.
- Any expiration or revocation information.

### 2.3 Audit continuity

Significant actions must produce traceable audit events.

### 2.4 Transaction consistency

Related database changes must be committed together when they represent one logical operation.

### 2.5 Migration accountability

Every schema change must be versioned and recorded.

---

## 3. Existing Migration Inventory

Earlier phases drafted the following migration files:

| Migration | Intended purpose | Verification status |
|---|---|---|
| `002_create_decision_ledger.sql` | Decision ledger persistence | Verify existence and execution |
| `003_create_authorization_routes.sql` | Authorization route persistence | Verify existence and execution |

The actual database directory and migration history must be inspected.

Do not assume that migration 001 exists, that migrations 002 and 003 were executed, or that their schemas match the current application code.

Record all actual migration files before creating additional migrations.

---

## 4. Required Logical Data Model

The following entities represent the intended database responsibilities.

### 4.1 Decision records

A decision record should contain:

- Decision ID
- Decision category
- Decision title
- Description
- Requesting principal ID
- Current decision status
- Priority
- Policy version
- Creation timestamp
- Last updated timestamp
- Revision number

### 4.2 Authorization records

An authorization record should contain:

- Authorization ID
- Decision ID
- Reviewer principal ID
- Required authority scope
- Authorization status
- Authority evidence reference
- Policy version
- Decision timestamp
- Expiration timestamp
- Revocation timestamp, when applicable

### 4.3 Audit events

An audit event should contain:

- Event ID
- Event type
- Aggregate type
- Aggregate ID
- Actor principal ID, when known
- Event timestamp
- Event sequence number
- Event payload
- Previous event hash, when hash chaining is implemented
- Event hash, when hash chaining is implemented

### 4.4 Authority evidence

Authority evidence should reference independently verified evidence.

It must not rely solely on a role, permission, or approval value supplied by the requesting application.

### 4.5 Policy versions

Policy records should preserve the version used to evaluate a decision.

Historical decisions must remain interpretable under the policy version that governed them at the time.

---

## 5. Target Relational Relationships

The intended relationships are:

```text
DECISION_RECORDS
       |
       | one-to-many
       v
AUTHORIZATION_RECORDS
       |
       | references verified authority evidence
       v
AUTHORITY_EVIDENCE

DECISION_RECORDS
       |
       | one-to-many
       v
AUDIT_EVENTS

POLICY_VERSIONS
       |
       | referenced by decisions and authorizations
       v
GOVERNANCE HISTORY
```

These are logical relationships. Actual foreign keys and table names must be reconciled against the installed schema.

---

## 6. Database Integrity Requirements

The database must enforce appropriate integrity constraints.

### 6.1 Primary keys

Every persistent record must have a unique primary key.

### 6.2 Foreign keys

Authorization records must reference existing decisions.

Audit events associated with a decision must reference a valid aggregate identifier.

### 6.3 Status constraints

Stored statuses must belong to the approved application status vocabulary.

Examples include:

- received
- under_review
- evidence_required
- recommendation_ready
- awaiting_authorization
- approved
- rejected
- returned
- closed

Authorization statuses include:

- not_required
- pending
- approved
- rejected
- expired
- revoked

### 6.4 Revision control

Decision updates must use optimistic concurrency or an equivalent mechanism.

A stale update must not silently replace a newer decision.

### 6.5 Timestamp consistency

Persist timestamps in UTC using a consistent database representation.

### 6.6 Data minimization

Do not store unnecessary sensitive personal information in decision payloads or audit records.

Use protected references where appropriate.

---

## 7. Transaction Reconciliation

Related operations must preserve consistency.

For example, an authorized decision execution may require:

1. Loading the current decision.
2. Verifying its revision.
3. Verifying authorization status.
4. Confirming identity and authority evidence.
5. Recording the execution event.
6. Updating the decision status.
7. Persisting the audit event.
8. Committing the transaction.

If any required operation fails, the logical operation must not be reported as successfully committed.

### Transaction requirements

- Use database transactions for logically related writes.
- Use parameterized SQL.
- Apply bounded lock and statement timeouts.
- Handle serialization failures and deadlocks safely.
- Avoid retrying non-idempotent external actions blindly.
- Use idempotency keys for retried requests.
- Record failures without falsely recording successful execution.

External services cannot be made atomic merely by placing database operations in a transaction. Use an outbox, durable job, or equivalent delivery mechanism when an external action must follow a committed database operation.

---

## 8. Migration Reconciliation Procedure

### Step 1 — Inventory migration files

From the repository root:

```bash
find database -type f
```

Identify all SQL migration files and their sequence.

### Step 2 — Inspect migration history

Review the migration tracking mechanism used by the application.

Confirm which migrations have actually been applied.

### Step 3 — Compare schema and application contracts

Compare:

- Table names
- Column names
- Column types
- Nullability
- Primary keys
- Foreign keys
- Unique constraints
- Indexes
- JSON or JSONB structures

### Step 4 — Identify inconsistencies

Create a remediation entry for every mismatch between application expectations and database reality.

### Step 5 — Verify migration ordering

Confirm that every migration depends only on objects created by earlier migrations.

### Step 6 — Test migrations safely

Use a disposable development or test database.

Do not run unreviewed migrations against production data.

### Step 7 — Verify rollback and recovery

Document whether each migration is reversible.

Where rollback is unsafe or impossible, provide a forward-recovery procedure.

---

## 9. Migration Safety Standards

Every new migration must:

- Have a unique sequential identifier.
- Use a descriptive filename.
- Avoid destructive changes without an approved recovery plan.
- Preserve existing records.
- Include appropriate indexes.
- Define constraints explicitly.
- Be reviewed before production execution.
- Be tested against a disposable database.
- Be recorded in migration history.

Never edit an already-applied production migration to change its historical behavior. Create a new migration instead.

---

## 10. Audit Consistency Requirements

The audit system must distinguish:

- A recommendation generated.
- An authorization requested.
- An authorization granted.
- An authorization rejected.
- An execution attempted.
- An execution completed.
- An execution failed.
- An authorization revoked.

These events must not be collapsed into one generic success event.

Audit integrity requires more than a hash field. The implementation must also protect against unauthorized alteration, deletion, reordering, and replacement of records.

Where stronger assurance is required, use signed checkpoints and independent retention or verification.

---

## 11. Database Security Requirements

The production database must use:

- Least-privilege database accounts.
- Separate development, test, and production credentials.
- Encrypted connections.
- Protected secret storage.
- Restricted administrative access.
- Backup and recovery procedures.
- Audited schema changes.
- Retention and deletion policies.
- Monitoring for unauthorized access.

Credentials must never be committed to the repository.

The `.env.example` file may document variable names but must contain no live credentials.

---

## 12. Database Verification Worksheet

| Verification item | Required evidence | Status |
|---|---|---|
| Migration files inventoried | File listing | To verify |
| Migration execution history known | Migration table or deployment record | To verify |
| Decision schema matches application contracts | Schema review | To verify |
| Authorization foreign keys enforced | Database inspection | To verify |
| Audit event relationships verified | Schema and query review | To verify |
| Status constraints validated | Database tests | To verify |
| Revision control implemented | Concurrency tests | To verify |
| Transaction boundaries verified | Integration tests | To verify |
| Idempotency behavior verified | Retry tests | To verify |
| Sensitive data minimized | Security review | To verify |
| Backup and recovery documented | Operational evidence | To verify |
| Production credentials protected | Configuration review | To verify |

---

## 13. Acceptance Criteria

Database reconciliation may be marked complete only when:

1. All existing migrations have been inventoried.
2. Applied migration history has been confirmed.
3. Application contracts match the actual database schema.
4. Required foreign keys and constraints exist.
5. Transaction boundaries have been tested.
6. Concurrent updates have been tested.
7. Retry and idempotency behavior has been tested.
8. Audit events are persisted consistently.
9. Database credentials are protected.
10. Recovery procedures are documented.

---

## 14. Phase 9 Completion Record

**Document:** Database Schema and Migration Reconciliation  
**Phase:** 9  
**File:** 5 of 12  
**Database inspection:** Pending  
**Migration verification:** Pending  
**Transaction verification:** Pending  
**Security verification:** Pending  
**Production acceptance:** Not granted

**Next document:** Phase 9 Executive Authorization Integration Corrections.
