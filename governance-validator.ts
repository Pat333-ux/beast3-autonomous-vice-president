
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

    const actorValid = Boolean(request.actorId?.trim());

    addCheck(
      "ACTOR_IDENTITY",
      "Actor identity",
      actorValid,
      "CRITICAL",
      actorValid
        ? "Actor identifier was supplied."
        : "Actor identifier is missing."
    );

    const operationValid = Boolean(request.operation?.trim());

    addCheck(
      "OPERATION_DEFINED",
      "Operation definition",
      operationValid,
      "ERROR",
      operationValid
        ? "Operation is identified."
        : "Operation is missing."
    );

    const policy = request.requiredPolicyVersion
      ? this.policies.getVersion(
          request.policyId,
          request.requiredPolicyVersion
        )
      : this.policies.getActive(request.policyId);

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

    const policyIntegrityValid =
      policyExists &&
      this.policies.verifyIntegrity(
        request.policyId,
        policy!.version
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

    const policyIsActive =
      policyExists &&
      this.policies.getActiveVersionNumber(request.policyId) ===
        policy!.version;

    addCheck(
      "POLICY_ACTIVE",
      "Policy activation",
      policyIsActive,
      "ERROR",
      policyIsActive
        ? "Policy version is currently active."
        : "Policy version is not the active version."
    );

    let actorRegistered = false;

    if (actorValid) {
      try {
        actorRegistered =
          this.authorityRegistry.getActor(request.actorId) !== undefined;
      } catch {
        actorRegistered = false;
      }
    }

    addCheck(
      "AUTHORITY_REGISTRATION",
      "Authority registry",
      actorRegistered,
      "CRITICAL",
      actorRegistered
        ? "Actor exists in the authority registry."
        : "Actor is not registered in the authority registry."
    );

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
        : "Human approval is required."
    );

    const delegationValid =
      !this.requireDelegation ||
      request.delegationVerified === true;

    addCheck(
      "DELEGATION",
      "Delegated authority",
      delegationValid,
      "CRITICAL",
      delegationValid
        ? "Delegation requirement is satisfied."
        : "Verified delegation is required."
    );

    const criticalFailure = checks.some(
      (check) =>
        !check.passed &&
        check.severity === "CRITICAL"
    );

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
