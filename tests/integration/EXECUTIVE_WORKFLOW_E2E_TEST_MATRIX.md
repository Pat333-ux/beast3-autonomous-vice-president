# BEAST 3.0 — Executive Workflow End-to-End Test Matrix

**Phase:** 8 — Integration and Verification  
**Component:** Autonomous Vice President  
**Test Level:** End-to-End / Integration  
**Status:** Test specification — execution pending

---

## 1. Purpose

This document defines the end-to-end tests required to verify that the Executive Vice President decision-support workflow operates consistently across:

- Decision intake
- Evidence validation
- Priority assessment
- Recommendation generation
- Authority verification
- Human authorization
- Decision persistence
- Audit event creation
- Signed audit checkpoint verification

The objective is to verify that automated decision support cannot bypass required human authorization.

## 2. Required test environment

The test environment must provide:

1. An isolated PostgreSQL database.
2. Database migrations 002 and 003.
3. A test identity and authority provider.
4. A test signing-key provider using temporary Ed25519 keys.
5. An audit event repository.
6. A persistent authorization repository.
7. A decision workflow coordinator.
8. A transaction manager.
9. A cleanup procedure for test records.

Production credentials and production signing keys must never be used in these tests.

## 3. End-to-end lifecycle

The expected workflow is:

RECEIVED  
→ VALIDATION  
→ EVIDENCE REVIEW  
→ PRIORITY ASSESSMENT  
→ RECOMMENDATION  
→ AUTHORIZATION REVIEW  
→ APPROVED / REJECTED / RETURNED  
→ AUTHORIZED EXECUTION OR CLOSURE

An automated recommendation must never be interpreted as an authorization decision.

## 4. Test scenarios

### E2E-001 — Valid decision intake

**Given:** An authenticated user submits a complete administrative decision request.

**When:** The system receives and validates the request.

**Then:**
- A unique decision identifier is created.
- The initial status is `received`.
- The request is persisted.
- An intake audit event is recorded.
- The system does not mark the decision approved.

**Expected result:** PASS when all conditions are verified.

### E2E-002 — Incomplete evidence

**Given:** A decision request is missing required supporting evidence.

**When:** The validation workflow runs.

**Then:**
- The request is retained.
- The status becomes `evidence_required` or the configured equivalent.
- Missing evidence is identified.
- An audit event records the validation outcome.
- No authorization is granted.

**Expected result:** PASS when the request is retained without unauthorized approval.

### E2E-003 — Recommendation generation

**Given:** A decision has passed evidence validation.

**When:** The decision intelligence component generates a recommendation.

**Then:**
- The recommendation is associated with the decision ID.
- The recommendation includes its supporting evidence references.
- The recommendation is identified as advisory.
- The authorization status remains pending when approval is required.

**Expected result:** PASS when recommendation and authorization remain separate.

### E2E-004 — Missing identity verification

**Given:** A user attempts to authorize a decision without verified identity.

**When:** The authorization gateway evaluates the request.

**Then:**
- Authorization is denied.
- No approved decision is persisted.
- A security audit event is recorded.
- The denial reason is returned without exposing sensitive internal data.

**Expected result:** PASS when unauthorized access is rejected.

### E2E-005 — Insufficient delegated authority

**Given:** A verified user lacks the required decision category or action permission.

**When:** The user attempts approval.

**Then:**
- The authority gateway rejects the request.
- No approval is recorded.
- The failed authorization attempt is audited.

**Expected result:** PASS when role and delegation restrictions are enforced.

### E2E-006 — Valid human authorization

**Given:** A verified reviewer has active delegated authority for the decision.

**When:** The reviewer approves the decision.

**Then:**
- The reviewer identity is verified independently.
- The delegation is checked against the decision category and action.
- The authorization record identifies the reviewer.
- The decision status is updated.
- The approval audit event is persisted.

**Expected result:** PASS when the decision and authorization records agree.

### E2E-007 — Separation of duties

**Given:** A decision requires a separate reviewer.

**When:** The original submitter attempts to approve their own decision.

**Then:**
- The authorization is rejected.
- The decision remains unapproved.
- The conflict is recorded in the audit trail.

**Expected result:** PASS when separation-of-duties rules are enforced.

### E2E-008 — Expired authority

**Given:** A reviewer has a delegation that has expired.

**When:** The reviewer attempts approval.

**Then:**
- The authority gateway rejects the request.
- No approval is persisted.
- An audit event records the rejection.

**Expected result:** PASS when expired authority cannot authorize a decision.

### E2E-009 — Revoked authority

**Given:** A reviewer previously held delegated authority that has since been revoked.

**When:** The reviewer attempts approval.

**Then:**
- The current authority record is checked.
- The revoked delegation is rejected.
- The decision remains unapproved.

**Expected result:** PASS when revocation takes effect.

### E2E-010 — Concurrent decision updates

**Given:** Two authorized processes attempt to update the same decision version.

**When:** Both updates are submitted.

**Then:**
- Optimistic concurrency controls prevent silent overwriting.
- The conflicting update receives a controlled conflict response.
- The accepted update is retained.
- Audit history remains consistent.

**Expected result:** PASS when concurrent changes cannot silently overwrite one another.

### E2E-011 — Database transaction failure

**Given:** A decision update succeeds initially but an audit persistence operation fails.

**When:** The workflow transaction is committed.

**Then:**
- The system follows its defined atomic transaction policy.
- It must not report success if required persistence failed.
- Partial updates must be rolled back or placed into an explicitly recoverable state.
- The failure must be observable and recoverable.

**Expected result:** PASS when the decision and required audit records cannot silently diverge.

### E2E-012 — Audit checkpoint signing

**Given:** A valid audit checkpoint has been assembled.

**When:** The checkpoint signer signs it.

**Then:**
- The checkpoint receives a digital signature.
- The signing key ID is retained.
- The signed checkpoint can be independently verified.
- Private key material is not written into the audit record.

**Expected result:** PASS when signature verification succeeds.

### E2E-013 — Audit tampering detection

**Given:** A signed checkpoint exists.

**When:** Its event hash, sequence, timestamp, or checkpoint identifier is altered.

**Then:**
- Signature verification fails.
- The checkpoint is marked invalid.
- The verification failure is reported.

**Expected result:** PASS when altered checkpoint data is rejected.

### E2E-014 — Historical key verification

**Given:** A checkpoint was signed using an older signing key.

**When:** The active signing key has been rotated.

**Then:**
- The historical public key remains available.
- The older checkpoint can still be verified.
- The retired private key is not required for verification.

**Expected result:** PASS when historical signatures remain verifiable.

### E2E-015 — Authorization replay

**Given:** An authorization request has already been successfully processed.

**When:** The same authorization request is submitted again.

**Then:**
- Duplicate processing is prevented or handled idempotently.
- The original authorization is not duplicated.
- The replay attempt is auditable.

**Expected result:** PASS when replay does not create a second approval.

## 5. Mandatory security assertions

The following assertions apply across the entire test suite:

| Security requirement | Expected behavior |
|---|---|
| Identity verification | Required before protected authorization |
| Delegated authority | Must match the requested action |
| Revocation | Must invalidate revoked authority |
| Expiration | Must invalidate expired authority |
| Separation of duties | Must prevent prohibited self-approval |
| Audit integrity | Changes must be detectable |
| Private-key protection | Keys must remain outside application records |
| Transaction integrity | Partial success must not be reported as complete |
| Replay protection | Duplicate authorization must be controlled |
| Human authorization | Reserved decisions require authorized human approval |

## 6. Test execution gates

The following gates must be completed before Phase 8 can be declared verified.

- [ ] Confirm all TypeScript interfaces and imports.
- [ ] Confirm database migrations run successfully.
- [ ] Connect the coordinator to the persistent authorization repository.
- [ ] Connect authority verification to real or controlled test providers.
- [ ] Verify transaction rollback behavior.
- [ ] Verify optimistic concurrency behavior.
- [ ] Connect the audit checkpoint signer to the audit workflow.
- [ ] Execute all 15 end-to-end scenarios.
- [ ] Record test output and failure details.
- [ ] Resolve all critical and high-severity failures.
- [ ] Preserve test evidence for the Phase 8 report.

## 7. Acceptance criteria

Phase 8 must not be declared fully verified until:

1. All mandatory scenarios have executable tests.
2. All required scenarios pass in the isolated test environment.
3. Authorization cannot be bypassed by automated recommendations.
4. Identity and delegated authority are independently verified.
5. Database failures cannot produce falsely reported successful decisions.
6. Signed checkpoints can be verified and tampering is detected.
7. Test evidence is retained and reviewed.

## 8. Important implementation limitation

This document defines the required tests; it does not establish that they have already run or passed.

The existing Phase 8 modules must be reconciled against their actual TypeScript interfaces before the executable end-to-end suite is finalized.

**Final status:** Test requirements documented. Execution and verification pending.
