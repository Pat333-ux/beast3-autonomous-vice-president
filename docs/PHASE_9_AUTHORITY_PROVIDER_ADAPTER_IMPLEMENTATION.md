# Phase 9 — Authority Provider Adapter Implementation

**Repository:** `beast3-autonomous-vice-president`  
**Phase:** 9 — Integration Reconciliation and Automated Build Verification  
**Document:** Authority Provider Adapter Implementation  
**Status:** Implementation Standard — Provider Integration Pending

---

## 1. Purpose

This document defines the implementation requirements for authority provider adapters used by the BEAST 3.0 Autonomous Vice President.

The purpose is to establish a reliable boundary between executive application logic and the external or independently maintained sources that verify:

- Authenticated identity.
- Organizational roles.
- Delegated authority.
- Approval permissions.
- Financial and operational limits.
- Authority expiration.
- Authority revocation.

The application must not treat its own unverified assertions as proof of authority.

This document establishes the target implementation. It does not claim that an external provider has already been connected.

---

## 2. Architecture

The authority integration should use a provider-independent architecture.

```text
EXECUTIVE APPLICATION
        |
        v
AUTHORITY VERIFICATION SERVICE
        |
        v
PROVIDER INTERFACE
        |
        +--------------------+
        |                    |
        v                    v
IDENTITY PROVIDER      AUTHORITY PROVIDER
        |                    |
        v                    v
AUTHENTICATION         ROLE AND DELEGATION
EVIDENCE               EVIDENCE
        |                    |
        +----------+---------+
                   |
                   v
          VERIFIED RESULT
                   |
                   v
          EXECUTION GATE
```

The application should depend on interfaces rather than a particular identity or authority vendor.

---

## 3. Provider Responsibilities

### 3.1 Identity provider

The identity provider must establish:

- Principal identifier.
- Authentication status.
- Authentication time.
- Authentication method.
- Credential expiration.
- Revocation status.
- Relevant authentication assurance level.

### 3.2 Authority provider

The authority provider must establish:

- Principal identifier.
- Organization identifier.
- Assigned role.
- Authority scope.
- Delegation source.
- Permitted actions.
- Applicable restrictions.
- Effective date.
- Expiration date.
- Revocation status.
- Approval limits.

### 3.3 Policy provider

Where policies are stored independently, the policy provider must return:

- Policy identifier.
- Policy version.
- Effective date.
- Applicable action category.
- Required approvals.
- Restrictions.
- Policy status.

The policy engine must reject unknown or unverifiable policy versions for actions requiring policy enforcement.

---

## 4. Common Provider Contract

The following is a target TypeScript contract. Reconcile names and types against existing source files before adding it.

```typescript
export interface ProviderRequest {
  principalId: string;
  organizationId: string;
  action: string;
  resourceId?: string;
  correlationId: string;
}

export interface ProviderEvidence {
  providerId: string;
  evidenceId: string;
  issuedAt: string;
  expiresAt?: string;
  verified: boolean;
}

export interface ProviderResult<T> {
  success: boolean;
  data?: T;
  evidence?: ProviderEvidence;
  errorCode?: string;
}

export interface IdentityProvider {
  verifyIdentity(
    request: ProviderRequest
  ): Promise<ProviderResult<IdentityEvidence>>;
}

export interface AuthorityProvider {
  verifyAuthority(
    request: ProviderRequest
  ): Promise<ProviderResult<AuthorityEvidence>>;
}

export interface PolicyProvider {
  resolvePolicy(
    action: string,
    organizationId: string
  ): Promise<ProviderResult<PolicyEvidence>>;
}

export interface IdentityEvidence {
  principalId: string;
  authenticated: boolean;
  authenticatedAt: string;
  assuranceLevel: string;
  credentialExpiresAt?: string;
}

export interface AuthorityEvidence {
  principalId: string;
  organizationId: string;
  role: string;
  scopes: string[];
  permittedActions: string[];
  effectiveAt: string;
  expiresAt?: string;
  revoked: boolean;
  maximumValue?: number;
}

export interface PolicyEvidence {
  policyId: string;
  version: string;
  effectiveAt: string;
  requiredApprovals: number;
  permitted: boolean;
}
```

The application must validate provider responses at runtime. TypeScript interfaces do not validate untrusted network responses.

---

## 5. Adapter Design Requirements

Each adapter must:

1. Implement its declared provider interface.
2. Authenticate its connection to the provider.
3. Validate returned data.
4. Enforce request timeouts.
5. Handle provider unavailability.
6. Record correlation identifiers.
7. Avoid logging credentials or sensitive tokens.
8. Reject malformed responses.
9. Distinguish denied results from provider errors.
10. Support provider rotation without changing domain policies.

An adapter must not convert a provider error into a successful authorization.

---

## 6. Fail-Closed Behavior

The authority integration must fail closed.

| Condition | Required behavior |
|---|---|
| Provider confirms identity | Continue identity checks |
| Provider rejects identity | Deny |
| Provider unavailable | Deny privileged execution |
| Provider returns malformed evidence | Deny |
| Authority record missing | Deny |
| Delegation expired | Deny |
| Delegation revoked | Deny |
| Requested scope not granted | Deny |
| Policy provider unavailable | Do not execute policy-governed action |
| Provider evidence expired | Reverify before execution |

Cached evidence must not be used beyond its approved validity period.

Any caching policy must define maximum age, revocation behavior, and invalidation requirements.

---

## 7. Evidence Validation

Provider evidence must be validated for:

- Expected provider identity.
- Correct principal.
- Correct organization.
- Correct requested action.
- Correct resource scope.
- Valid issue time.
- Valid expiration.
- Revocation status.
- Signature or authenticated transport where applicable.
- Correlation with the current request.

A valid provider response for one action must not be reused to authorize a different action.

---

## 8. Provider Failure Classification

Use stable error categories.

| Error code | Meaning |
|---|---|
| `PROVIDER_UNAVAILABLE` | Provider cannot be reached |
| `PROVIDER_TIMEOUT` | Provider did not respond in time |
| `PROVIDER_UNAUTHENTICATED` | Provider connection is not authenticated |
| `PROVIDER_RESPONSE_INVALID` | Response failed validation |
| `IDENTITY_NOT_VERIFIED` | Identity could not be established |
| `AUTHORITY_NOT_FOUND` | No applicable authority record |
| `AUTHORITY_REVOKED` | Authority has been revoked |
| `AUTHORITY_EXPIRED` | Authority has expired |
| `AUTHORITY_SCOPE_MISMATCH` | Authority does not cover the requested action |
| `POLICY_NOT_FOUND` | Required policy could not be resolved |
| `POLICY_INVALID` | Policy evidence is invalid |

Provider errors must be logged without exposing confidential credentials or unnecessary personal information.

---

## 9. Provider Selection and Configuration

Provider selection must be controlled through validated configuration.

The application must not accept an arbitrary provider URL or credential supplied by an ordinary action request.

Configuration must be:

- Restricted to authorized operators.
- Validated at startup.
- Stored outside source code where appropriate.
- Version-controlled without secrets.
- Audited when changed.

Provider configuration changes must not silently increase executive authority.

---

## 10. Testing Requirements

Create automated tests for:

### Identity adapter

- Valid identity.
- Invalid identity.
- Expired authentication.
- Revoked credential.
- Malformed response.
- Timeout.
- Provider unavailable.

### Authority adapter

- Valid delegated authority.
- Missing authority.
- Expired delegation.
- Revoked delegation.
- Scope mismatch.
- Incorrect organization.
- Financial limit exceeded.
- Malformed evidence.

### Policy adapter

- Valid policy.
- Unknown policy.
- Expired policy.
- Denied action.
- Missing approval requirement.
- Provider unavailable.

### Integration

- Identity verified but authority denied.
- Authority verified but policy denied.
- Provider timeout during final execution check.
- Evidence changes between review and execution.
- Provider failure after an authorization request.
- Duplicate request with the same correlation or idempotency key.

Every denial test must confirm that no privileged side effect occurred.

---

## 11. Monitoring and Operational Requirements

Provider adapters must expose operational health information without revealing sensitive data.

Monitor:

- Provider availability.
- Request latency.
- Timeout frequency.
- Authentication failures.
- Invalid response frequency.
- Authority denial frequency.
- Expired evidence frequency.
- Provider configuration changes.

Provider health must not be confused with authorization success.

A healthy provider does not mean a principal is authorized.

---

## 12. Integration Targets

Reconcile this standard with the following previously identified modules where they exist:

- `src/decisions/authority-verification.ts`
- `src/integration/authority-verification-gateway.ts`
- `src/integration/decision-authorization-coordinator.ts`
- `src/decisions/authorization-router.ts`
- `executive-identity.ts`
- `authority-registry.ts`
- `executive-delegation.ts`

Before implementation:

1. Confirm the actual source files.
2. Inspect existing exported interfaces.
3. Identify duplicate provider contracts.
4. Select one canonical contract.
5. Update consumers to use that contract.
6. Add provider adapters.
7. Add automated tests.
8. Verify compilation.

Do not create duplicate interfaces simply because a similar contract already exists.

---

## 13. Acceptance Criteria

Provider integration may be marked complete only when:

1. A trusted identity provider is connected.
2. A trusted authority source is connected.
3. Provider authentication is verified.
4. Responses are validated at runtime.
5. Expiration and revocation are enforced.
6. Authority scope is enforced.
7. Provider errors fail closed.
8. Sensitive provider data is protected.
9. Provider health is monitored.
10. Automated positive and negative tests pass.
11. The final execution gate uses fresh evidence.
12. Integration results are documented.

---

## 14. Governance Boundary

Provider adapters verify authority; they do not create it.

The existence of a role, database record, wallet, credential, software permission, or automated provider response does not independently establish legal or constitutional authority.

All authority must originate from the organization's valid governing instruments and applicable delegation process.

The Autonomous Vice President may exercise only the authority formally delegated to it.

---

## 15. Phase 9 Completion Record

**Document:** Authority Provider Adapter Implementation  
**Phase:** 9  
**File:** 7 of 12  
**Provider interfaces:** Standard documented  
**Identity provider:** Not yet confirmed  
**Authority provider:** Not yet confirmed  
**Policy provider:** Not yet confirmed  
**Runtime integration:** Pending  
**Automated tests:** Pending  
**Production acceptance:** Not granted

**Next document:** Phase 9 Transaction and Audit Consistency Corrections.
