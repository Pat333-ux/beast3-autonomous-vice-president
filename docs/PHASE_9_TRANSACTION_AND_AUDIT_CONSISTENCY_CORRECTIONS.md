# Phase 9 — Transaction and Audit Consistency Corrections

**Repository:** `beast3-autonomous-vice-president`  
**Phase:** 9 — Integration Reconciliation and Automated Build Verification  
**Document:** Transaction and Audit Consistency Corrections  
**Status:** Required Reliability Remediation

---

## 1. Purpose

This document establishes the transaction consistency, audit persistence, and execution recovery requirements for the BEAST 3.0 Autonomous Vice President.

The objective is to guarantee that executive decisions, authorization records, execution attempts, and audit evidence remain consistent and traceable.

The system must never claim that an action succeeded merely because a request was accepted or an execution process was started.

---

## 2. Core Consistency Principle

Every privileged operation must produce a verifiable sequence of events.

The required relationship is:

```text
REQUEST
   |
   v
IDENTITY VERIFICATION
   |
   v
AUTHORITY VERIFICATION
   |
   v
POLICY EVALUATION
   |
   v
APPROVAL VERIFICATION
   |
   v
EXECUTION RECORD
   |
   v
AUDIT PERSISTENCE
   |
   v
CONFIRMED RESULT
```

If a required step fails, the system must record the failure and must not report successful completion.

---

## 3. Transaction Boundaries

A logical executive operation may involve:

- Decision record updates.
- Authorization record updates.
- Execution request creation.
- Audit event creation.
- Outbox event creation.
- Result reconciliation.

Database operations that represent one logical state transition should use a shared transaction where possible.

### Required transaction behavior

1. Begin transaction.
2. Load current decision and authorization records.
3. Verify expected record revisions.
4. Verify authorization state.
5. Apply permitted state changes.
6. Insert corresponding audit events.
7. Insert required outbox messages.
8. Commit transaction.
9. Report the committed result.

If any required database write fails before commit, roll back the transaction.

An external action must not be treated as reversible merely because the database transaction can roll back.

---

## 4. External Execution and the Transactional Outbox

External operations require special handling.

A database transaction cannot atomically guarantee that an external agency, payment provider, notification service, or other independent system performed an action.

The system should use a transactional outbox pattern.

### Target workflow

```text
AUTHORIZED REQUEST
       |
       v
DATABASE TRANSACTION
       |
       +---- Update decision state
       |
       +---- Insert execution request
       |
       +---- Insert audit event
       |
       +---- Insert outbox event
       |
       v
COMMIT
       |
       v
OUTBOX WORKER
       |
       v
EXTERNAL SERVICE
       |
       v
RESULT RECONCILIATION
       |
       v
FINAL AUDIT EVENT
```

The outbox worker must process only committed records.

Each outbox event must have:

- Unique event ID.
- Event type.
- Aggregate ID.
- Payload version.
- Creation timestamp.
- Delivery status.
- Attempt count.
- Next retry timestamp.
- Last error category.
- Completion timestamp.

---

## 5. Idempotency Requirements

Every operation that may be retried must have an idempotency strategy.

The system must distinguish a duplicate request from a genuinely new action.

An idempotency record should include:

- Idempotency key.
- Requesting principal.
- Action type.
- Request fingerprint.
- Original operation ID.
- Current operation status.
- Creation timestamp.
- Expiration or retention policy.

If a repeated request uses the same key and same request fingerprint, the system should return the original operation result or current status.

If the same key is reused with a different request fingerprint, reject the request.

Do not execute a financial or external operation twice because a network response was lost.

---

## 6. Audit Event Requirements

Every significant action must generate an appropriate audit event.

Required event categories include:

| Event | Description |
|---|---|
| `decision.created` | New decision received |
| `decision.updated` | Decision information changed |
| `decision.recommended` | Recommendation generated |
| `authorization.requested` | Approval requested |
| `authorization.approved` | Authorization granted |
| `authorization.rejected` | Authorization denied |
| `authorization.revoked` | Authorization withdrawn |
| `execution.requested` | Execution requested |
| `execution.started` | Execution process started |
| `execution.completed` | Execution confirmed |
| `execution.failed` | Execution failed |
| `execution.reconciled` | Uncertain result reconciled |
| `policy.changed` | Policy configuration changed |
| `authority.changed` | Authority assignment changed |

Audit events must distinguish an attempted operation from a completed operation.

---

## 7. Audit Event Structure

The following is a proposed event structure.

Reconcile it with existing audit contracts before implementation.

```typescript
export interface ExecutiveAuditEvent {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  correlationId: string;
  actorPrincipalId?: string;
  occurredAt: string;
  schemaVersion: number;
  payload: Record<string, unknown>;
  previousEventHash?: string;
  eventHash?: string;
}
```

The implementation must validate payloads at runtime.

Sensitive personal information, credentials, authentication tokens, and unnecessary confidential data must not be placed in audit payloads.

---

## 8. Audit Integrity and Protection

Audit records must be protected against:

- Unauthorized modification.
- Unauthorized deletion.
- Event substitution.
- Event reordering.
- Duplicate event insertion.
- Unauthorized access.
- Silent alteration of historical evidence.

Where hash chaining is implemented, each event must be verified against the preceding event.

Hash chaining alone does not prevent a privileged attacker from rewriting the entire chain.

Additional protections should include:

- Digitally signed checkpoints.
- Restricted audit write permissions.
- Independent backup or retention.
- Periodic integrity verification.
- Separate administrative control.
- Alerting for verification failures.

Signing keys must be stored outside source code in protected key management infrastructure.

---

## 9. Concurrency Control

Concurrent requests must not silently overwrite each other.

The system should use:

- Revision numbers.
- Optimistic concurrency checks.
- Unique database constraints.
- Transaction isolation appropriate to the operation.
- Explicit conflict responses.

For example:

```sql
UPDATE decision_records
SET status = $1,
    revision = revision + 1,
    updated_at = CURRENT_TIMESTAMP
WHERE decision_id = $2
  AND revision = $3;
```

The application must verify that exactly one row was updated.

If zero rows were updated, the record may have changed since it was read. The operation must be rejected or reconciled.

---

## 10. Failure and Recovery Model

The system must explicitly represent uncertain execution outcomes.

Recommended statuses:

- `pending`
- `committed`
- `queued`
- `executing`
- `completed`
- `failed`
- `unknown`
- `reconciliation_required`
- `cancelled`

An `unknown` result must not be interpreted as success or failure without additional evidence.

For external operations, the system should first query the external provider or reconcile the operation using its original idempotency key before attempting another execution.

---

## 11. Retry Requirements

Retries must be controlled.

The retry process must:

1. Use bounded attempts.
2. Apply exponential backoff where appropriate.
3. Respect provider rate limits.
4. Preserve the original operation ID.
5. Preserve the original idempotency key.
6. Record each attempt.
7. Stop on permanent failures.
8. Escalate unresolved outcomes.

Do not retry authorization failures as if they were temporary infrastructure failures.

---

## 12. Audit Failure Handling

If required audit persistence fails:

- Do not report the operation as successfully committed.
- Roll back the transaction if the audit event is part of that transaction.
- Preserve enough diagnostic information to investigate the failure.
- Raise an operational alert.
- Prevent privileged execution from bypassing required audit controls.

A separately retained emergency logging channel may be used for diagnostic purposes, but it must not substitute for the required durable audit record.

---

## 13. Required Integration Tests

| Test scenario | Expected behavior |
|---|---|
| Decision update and audit insert succeed | Commit both |
| Audit insert fails | Roll back required transaction |
| Authorization changes concurrently | Reject stale operation |
| Duplicate idempotency key | Return original operation |
| Same key with different payload | Reject |
| Outbox worker unavailable | Preserve queued event |
| External provider timeout | Mark outcome unknown or retry safely |
| External provider confirms success | Record completion |
| External provider confirms rejection | Record failure |
| Audit checkpoint invalid | Raise integrity alert |
| Unauthorized audit modification | Detect or prevent |
| Database connection lost before commit | Do not report success |
| Database connection lost after uncertain commit | Reconcile before retry |
| Retry limit exceeded | Escalate unresolved operation |

Tests must verify database state and audit evidence, not merely HTTP response codes.

---

## 14. Source Reconciliation Targets

Inspect these previously drafted modules where present:

- `src/integration/postgres-transaction-manager.ts`
- `src/integration/decision-authorization-coordinator.ts`
- `src/integration/integration-contracts.ts`
- `src/decisions/persistent-decision-ledger.ts`
- `src/decisions/persistent-authorization-router.ts`
- `src/decisions/audit-integrity.ts`
- `src/decisions/audit-checkpoint-signing.ts`

Verify:

1. Transaction ownership.
2. Shared database connection usage.
3. Error propagation.
4. Revision checks.
5. Audit insertion order.
6. Outbox requirements.
7. Idempotency enforcement.
8. Retry behavior.
9. Audit checkpoint verification.

These are reconciliation targets, not confirmation that all modules currently exist or work.

---

## 15. Operational Monitoring

Monitor:

- Transaction failure rate.
- Database connection failures.
- Serialization conflicts.
- Audit persistence failures.
- Outbox queue depth.
- Outbox delivery latency.
- Duplicate requests.
- Retry counts.
- Unknown execution outcomes.
- Audit integrity verification failures.

Alerts must distinguish infrastructure problems from authorization denials.

---

## 16. Acceptance Criteria

Transaction and audit reconciliation may be marked complete only when:

1. Related database writes use appropriate transactions.
2. External actions use durable execution tracking.
3. Idempotency is enforced.
4. Audit events are persisted reliably.
5. Concurrent updates are controlled.
6. Uncertain outcomes are explicitly represented.
7. Retries cannot create duplicate privileged actions.
8. Audit integrity is independently verifiable.
9. Required failure scenarios pass automated tests.
10. Operational alerts are configured.
11. Recovery procedures are documented.

---

## 17. Governance Requirement

No executive action may be recorded as completed solely because the Autonomous Vice President generated a recommendation, received an approval response, or submitted an external request.

Completion requires verifiable evidence of the actual result.

The system must preserve an accurate distinction between:

- Proposed.
- Authorized.
- Submitted.
- Executing.
- Completed.
- Failed.
- Uncertain.

This distinction is mandatory for financial accountability, governance oversight, and operational trust.

---

## 18. Phase 9 Completion Record

**Document:** Transaction and Audit Consistency Corrections  
**Phase:** 9  
**File:** 8 of 12  
**Transaction verification:** Pending  
**Outbox implementation:** Pending  
**Idempotency verification:** Pending  
**Audit integrity verification:** Pending  
**Recovery testing:** Pending  
**Production acceptance:** Not granted

**Next document:** Phase 9 Automated Build Verification Script.
