```ts
import {
  PolicyVersioning
} from "./policy-versioning";

import {
  AuthorityRegistry
} from "./authority-registry";

export type GovernanceValidationStatus =
  | "VALID"
  | "INVALID"
  | "REQUIRES_HUMAN_REVIEW";

export type GovernanceCheckSeverity =
  | "INFO"
  | "WARNING"
  | "ERROR"
  | "CRITICAL";

export interface GovernanceCheck {
  checkId: string;
  name: string;
  passed: boolean;
  severity: GovernanceCheckSeverity;
  message: string;
}

export interface GovernanceValidationRequest {
  actorId: string;
  policyId: string;
  requiredPolicyVersion?: string;
  operation: string;
  humanApprovalVerified: boolean;
  delegationVerified: boolean;
  delegationId?: string;
}

export interface GovernanceValidationResult {
  status: GovernanceValidationStatus;
  authorizedToProceed: boolean;
  actorId: string;
  policyId: string;
  policyVersion?: string;
  checks: GovernanceCheck[];
  validatedAt: string;
}

export interface GovernanceValidatorOptions {
  requireHumanApproval?: boolean;
  requireDelegation?: boolean;
}

export class GovernanceValidator {
  private readonly policies: PolicyVersioning;
  private readonly authorityRegistry: AuthorityRegistry;
  private readonly requireHumanApproval: boolean;
  private readonly requireDelegation: boolean;

  constructor(
    policies: PolicyVersioning,
    authorityRegistry: AuthorityRegistry,
    options: GovernanceValidatorOptions = {}
  ) {
    this.policies = policies;
    this.authorityRegistry = authorityRegistry;

    this.requireHumanApproval =
      options.requireHumanApproval ?? true;

    this.requireDelegation =
      options.requireDelegation ?? true;
  }

  validate(
    request: GovernanceValidationRequest
  ): GovernanceValidationResult {
    const checks: GovernanceCheck[] = [];

    const addCheck = (
      checkId: string,
      name: string,
      passed: boolean,
      severity: GovernanceCheckSeverity,
      message: string
    ): void => {
      checks.push({
        checkId,
        name,
        passed,
        severity,
        message
      });
    };

    // 1. Validate actor identity.
    const actorValid =
      typeof request.actorId === "string" &&
      request.actorId.trim().length > 0;

    addCheck(
      "ACTOR_IDENTITY",
      "Actor identity",
      actorValid,
      "CRITICAL",
      actorValid
        ? "Actor identifier was supplied."
        : "Actor identifier is missing or invalid."
    );

    // 2. Validate requested operation.
    const operationValid =
      typeof request.operation === "string" &&
      request.operation.trim().length > 0;

    addCheck(
      "OPERATION_DEFINED",
      "Operation definition",
      operationValid,
      "CRITICAL",
      operationValid
        ? "Operation is identified."
        : "Operation is missing or invalid."
    );

    // 3. Locate the requested policy version.
    const policyIdValid =
      typeof request.policyId === "string" &&
      request.policyId.trim().length > 0;

    const policy =
      actorValid && policyIdValid
        ? request.requiredPolicyVersion
          ? this.policies.getVersion(
              request.policyId,
              request.requiredPolicyVersion
            )
          : this.policies.getActive(request.policyId)
        : undefined;

    const policyExists = policy !== undefined;

    addCheck(
      "POLICY_EXISTS",
      "Policy availability",
      policyExists,
      "CRITICAL",
      policyExists
        ? "Required governance policy was found."
        : "Required governance policy is unavailable."
    );

    // 4. Verify policy integrity.
    const policyIntegrityValid =
      policyExists &&
      this.policies.verifyIntegrity(
        request.policyId,
        policy.version
      );

    addCheck(
      "POLICY_INTEGRITY",
      "Policy integrity",
      policyIntegrityValid,
      "CRITICAL",
      policyIntegrityValid
        ? "Policy content hash matches its published record."
        : "Policy integrity could not be verified."
    );

    // 5. Confirm that the requested version is active.
    const policyIsActive =
      policyExists &&
      this.policies.getActiveVersionNumber(request.policyId) ===
        policy.version;

    addCheck(
      "POLICY_ACTIVE",
      "Policy activation",
      policyIsActive,
      "ERROR",
      policyIsActive
        ? "Policy version is currently active."
        : "Policy version is not the active version."
    );

    // 6. Find the actor using the registry's actual public interface.
    const authorityRecord = actorValid
      ? this.authorityRegistry.list().find(
          (record) => record.identityId === request.actorId
        )
      : undefined;

    const now = Date.now();

    const authorityRegistered =
      authorityRecord !== undefined &&
      authorityRecord.status === "ACTIVE" &&
      Date.parse(authorityRecord.validFrom) <= now &&
      (
        !authorityRecord.validUntil ||
        Date.parse(authorityRecord.validUntil) > now
      );

    addCheck(
      "AUTHORITY_REGISTRATION",
      "Authority registry",
      authorityRegistered,
      "CRITICAL",
      authorityRegistered
        ? "Actor has an active authority registration."
        : "Actor is missing, inactive, or outside the registered validity period."
    );

    // 7. Ask the registry to verify permission and delegated authority.
    let authorityDecision = {
      allowed: false,
      reason: "AUTHORITY_CHECK_NOT_PERFORMED"
    };

    if (authorityRegistered && operationValid) {
      try {
        authorityDecision = this.authorityRegistry.check({
          identityId: request.actorId,
          permission: request.operation,
          delegationId: request.delegationId
        });
      } catch {
        authorityDecision = {
          allowed: false,
          reason: "AUTHORITY_CHECK_FAILED"
        };
      }
    }

    addCheck(
      "OPERATION_AUTHORITY",
      "Operation permission",
      authorityDecision.allowed,
      "CRITICAL",
      authorityDecision.allowed
        ? "Authority registry approved the requested operation."
        : `Operation was not authorized: ${authorityDecision.reason}`
    );

    // 8. Enforce delegation requirements.
    const delegationExempt =
      authorityRecord?.role === "EXECUTIVE_GOVERNING_OFFICER" ||
      authorityRecord?.role === "SYSTEM_SERVICE";

    const delegationValid =
      !this.requireDelegation ||
      (
        delegationExempt ||
        (
          request.delegationVerified === true &&
          typeof request.delegationId === "string" &&
          request.delegationId.trim().length > 0 &&
          authorityRecord?.delegationId === request.delegationId
        )
      );

    addCheck(
      "DELEGATION",
      "Delegated authority",
      delegationValid,
      "CRITICAL",
      delegationValid
        ? "Delegation requirements are satisfied."
        : "A verified matching delegation is required."
    );

    // 9. Enforce human approval.
    const approvalValid =
      !this.requireHumanApproval ||
      request.humanApprovalVerified === true;

    addCheck(
      "HUMAN_APPROVAL",
      "Human approval",
      approvalValid,
      "ERROR",
      approvalValid
        ? "Human approval requirement is satisfied."
        : "Verified human approval is required."
    );

    // Critical failures prohibit authorization.
    const criticalFailure = checks.some(
      (check) =>
        !check.passed &&
        check.severity === "CRITICAL"
    );

    // Ordinary failures require human review.
    const ordinaryFailure = checks.some(
      (check) =>
        !check.passed &&
        check.severity === "ERROR"
    );

    const status: GovernanceValidationStatus =
      criticalFailure
        ? "INVALID"
        : ordinaryFailure
          ? "REQUIRES_HUMAN_REVIEW"
          : "VALID";

    return {
      status,
      authorizedToProceed: status === "VALID",
      actorId: request.actorId,
      policyId: request.policyId,
      policyVersion: policy?.version,
      checks,
      validatedAt: new Date().toISOString()
    };
  }
}
```
