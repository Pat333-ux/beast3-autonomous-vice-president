
export type AutomaticApprovalRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type AutomaticApprovalDecision =
  | "AUTO_APPROVED"
  | "HUMAN_REVIEW_REQUIRED"
  | "DENIED";

export interface AutomaticApprovalRequest {
  requestId: string;
  requesterId: string;
  operation: string;
  risk: AutomaticApprovalRisk;
  requestedAt: string;
  estimatedCost?: number;
  requiresExternalCommitment: boolean;
  involvesSensitiveData: boolean;
  affectsLegalRights: boolean;
  changesGovernance: boolean;
  changesOwnership: boolean;
}

export interface AutomaticApprovalContext {
  delegationVerified: boolean;
  identityVerified: boolean;
  policyVerified: boolean;
  auditAvailable: boolean;
  duplicateRequest: boolean;
  delegationPermitsOperation: boolean;
  budgetVerified: boolean;
  humanApprovalRequired: boolean;
}

export interface AutomaticApprovalResult {
  requestId: string;
  decision: AutomaticApprovalDecision;
  reasons: string[];
  evaluatedAt: string;
  executionAuthorized: false;
}

export interface AutomaticApprovalPolicy {
  enabled: boolean;
  permittedRiskLevels: AutomaticApprovalRisk[];
  maximumCost: number;
  requireAudit: boolean;
  prohibitSensitiveData: boolean;
  prohibitExternalCommitments: boolean;
}

const DEFAULT_POLICY: AutomaticApprovalPolicy = {
  enabled: false,
  permittedRiskLevels: ["LOW"],
  maximumCost: 0,
  requireAudit: true,
  prohibitSensitiveData: true,
  prohibitExternalCommitments: true
};

export class AutomaticApprovals {
  private readonly policy: AutomaticApprovalPolicy;

  constructor(
    policy: Partial<AutomaticApprovalPolicy> = {}
  ) {
    this.policy = {
      ...DEFAULT_POLICY,
      ...policy,
      permittedRiskLevels:
        policy.permittedRiskLevels ??
        DEFAULT_POLICY.permittedRiskLevels
    };

    if (
      !Number.isFinite(this.policy.maximumCost) ||
      this.policy.maximumCost < 0
    ) {
      throw new Error(
        "Automatic approval maximum cost must be non-negative."
      );
    }
  }

  evaluate(
    request: AutomaticApprovalRequest,
    context: AutomaticApprovalContext
  ): AutomaticApprovalResult {
    const reasons: string[] = [];

    if (!request.requestId || !request.requesterId) {
      throw new Error(
        "Request ID and requester ID are required."
      );
    }

    if (!request.operation.trim()) {
      throw new Error("Operation description is required.");
    }

    if (
      !Number.isFinite(Date.parse(request.requestedAt))
    ) {
      throw new Error("Invalid request timestamp.");
    }

    if (
      request.estimatedCost !== undefined &&
      (
        !Number.isFinite(request.estimatedCost) ||
        request.estimatedCost < 0
      )
    ) {
      throw new Error("Invalid estimated cost.");
    }

    if (!this.policy.enabled) {
      reasons.push(
        "Automatic approvals are disabled by default."
      );
    }

    if (
      !this.policy.permittedRiskLevels.includes(
        request.risk
      )
    ) {
      reasons.push(
        `Risk level ${request.risk} is not eligible for automatic approval.`
      );
    }

    if (!context.identityVerified) {
      reasons.push("Requester identity is not verified.");
    }

    if (!context.delegationVerified) {
      reasons.push("Delegated authority is not verified.");
    }

    if (!context.delegationPermitsOperation) {
      reasons.push(
        "Delegation does not explicitly permit this operation."
      );
    }

    if (!context.policyVerified) {
      reasons.push("Applicable policy is not verified.");
    }

    if (
      this.policy.requireAudit &&
      !context.auditAvailable
    ) {
      reasons.push(
        "Required audit capability is unavailable."
      );
    }

    if (context.duplicateRequest) {
      reasons.push(
        "Duplicate request detected; automatic approval is prohibited."
      );
    }

    if (context.humanApprovalRequired) {
      reasons.push(
        "Policy explicitly requires human approval."
      );
    }

    if (
      request.estimatedCost !== undefined &&
      request.estimatedCost > this.policy.maximumCost
    ) {
      reasons.push(
        "Estimated cost exceeds the automatic approval limit."
      );
    }

    if (!context.budgetVerified) {
      reasons.push("Budget availability is not verified.");
    }

    if (
      this.policy.prohibitSensitiveData &&
      request.involvesSensitiveData
    ) {
      reasons.push(
        "Requests involving sensitive data require human review."
      );
    }

    if (
      this.policy.prohibitExternalCommitments &&
      request.requiresExternalCommitment
    ) {
      reasons.push(
        "External commitments require human review."
      );
    }

    if (request.affectsLegalRights) {
      reasons.push(
        "Actions affecting legal rights require human authorization."
      );
    }

    if (request.changesGovernance) {
      reasons.push(
        "Governance changes cannot be automatically approved."
      );
    }

    if (request.changesOwnership) {
      reasons.push(
        "Ownership changes cannot be automatically approved."
      );
    }

    const decision: AutomaticApprovalDecision =
      reasons.length === 0
        ? "AUTO_APPROVED"
        : this.isAbsoluteProhibition(request, context)
          ? "DENIED"
          : "HUMAN_REVIEW_REQUIRED";

    return {
      requestId: request.requestId,
      decision,
      reasons,
      evaluatedAt: new Date().toISOString(),

      // Approval eligibility is not permission to execute.
      executionAuthorized: false
    };
  }

  private isAbsoluteProhibition(
    request: AutomaticApprovalRequest,
    context: AutomaticApprovalContext
  ): boolean {
    return (
      request.risk === "CRITICAL" ||
      request.changesOwnership ||
      request.changesGovernance ||
      context.duplicateRequest ||
      !context.identityVerified ||
      !context.delegationVerified ||
      !context.delegationPermitsOperation
    );
  }

  getPolicy(): AutomaticApprovalPolicy {
    return {
      ...this.policy,
      permittedRiskLevels: [
        ...this.policy.permittedRiskLevels
      ]
    };
  }
}
