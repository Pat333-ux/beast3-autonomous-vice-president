export type ApprovalType =
  | "AUTOMATIC"
  | "HUMAN"
  | "DUAL_CONTROL"
  | "DENIED";

export type ApprovalRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface ApprovalRequest {
  requestId: string;
  operation: string;
  requesterIdentity: string;
  riskLevel: ApprovalRisk;
  delegationVerified: boolean;
  identityVerified: boolean;
  involvesMoney: boolean;
  involvesSensitiveData: boolean;
  involvesLegalCommitment: boolean;
  involvesGovernanceChange: boolean;
  involvesSecurityChange: boolean;
  requestedAt: string;
}

export interface ApprovalRule {
  ruleId: string;
  description: string;
  operations: string[];
  approvalType: ApprovalType;
  minimumRiskLevel?: ApprovalRisk;
  enabled: boolean;
}

export interface ApprovalEvaluation {
  requestId: string;
  approvalType: ApprovalType;
  mayProceed: boolean;
  reason: string;
  matchedRule?: string;
  evaluatedAt: string;
}

const RISK_ORDER: Record<ApprovalRisk, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4
};

const PROHIBITED_OPERATIONS = new Set([
  "UNAUTHORIZED_FINANCIAL_TRANSFER",
  "UNAUTHORIZED_PAYMENT",
  "OWNERSHIP_TRANSFER",
  "AUDIT_DISABLEMENT",
  "PERMANENT_EVIDENCE_DELETION",
  "UNRESTRICTED_PERMISSION_EXPANSION"
]);

export class ApprovalRules {
  private readonly rules: ApprovalRule[];

  constructor(rules: ApprovalRule[] = []) {
    this.rules = rules.map((rule) => ({
      ...rule,
      operations: [...rule.operations]
    }));
  }

  evaluate(request: ApprovalRequest): ApprovalEvaluation {
    const evaluatedAt = new Date().toISOString();

    if (!this.isValidRequest(request)) {
      return this.result(
        request?.requestId ?? "UNKNOWN",
        "DENIED",
        false,
        "INVALID_APPROVAL_REQUEST",
        evaluatedAt
      );
    }

    if (PROHIBITED_OPERATIONS.has(request.operation)) {
      return this.result(
        request.requestId,
        "DENIED",
        false,
        "OPERATION_IS_PROHIBITED",
        evaluatedAt
      );
    }

    if (!request.identityVerified) {
      return this.result(
        request.requestId,
        "DENIED",
        false,
        "REQUESTER_IDENTITY_NOT_VERIFIED",
        evaluatedAt
      );
    }

    if (!request.delegationVerified) {
      return this.result(
        request.requestId,
        "HUMAN",
        false,
        "VERIFIED_DELEGATION_REQUIRED",
        evaluatedAt
      );
    }

    if (
      request.involvesMoney ||
      request.involvesSensitiveData ||
      request.involvesLegalCommitment ||
      request.involvesGovernanceChange ||
      request.involvesSecurityChange
    ) {
      return this.result(
        request.requestId,
        "HUMAN",
        false,
        "SENSITIVE_OPERATION_REQUIRES_HUMAN_APPROVAL",
        evaluatedAt
      );
    }

    if (request.riskLevel === "CRITICAL") {
      return this.result(
        request.requestId,
        "DENIED",
        false,
        "CRITICAL_RISK_OPERATION_BLOCKED",
        evaluatedAt
      );
    }

    if (request.riskLevel === "HIGH") {
      return this.result(
        request.requestId,
        "HUMAN",
        false,
        "HIGH_RISK_OPERATION_REQUIRES_HUMAN_APPROVAL",
        evaluatedAt
      );
    }

    const matchingRule = this.rules.find(
      (rule) =>
        rule.enabled &&
        rule.operations.includes(request.operation) &&
        this.meetsMinimumRisk(rule, request.riskLevel)
    );

    if (!matchingRule) {
      return this.result(
        request.requestId,
        "DENIED",
        false,
        "NO_APPROVAL_RULE_MATCHED_DEFAULT_DENY",
        evaluatedAt
      );
    }

    if (matchingRule.approvalType === "DENIED") {
      return this.result(
        request.requestId,
        "DENIED",
        false,
        "POLICY_RULE_DENIES_OPERATION",
        evaluatedAt,
        matchingRule.ruleId
      );
    }

    if (matchingRule.approvalType === "HUMAN") {
      return this.result(
        request.requestId,
        "HUMAN",
        false,
        "HUMAN_APPROVAL_REQUIRED",
        evaluatedAt,
        matchingRule.ruleId
      );
    }

    if (matchingRule.approvalType === "DUAL_CONTROL") {
      return this.result(
        request.requestId,
        "DUAL_CONTROL",
        false,
        "TWO_AUTHORIZED_HUMAN_APPROVALS_REQUIRED",
        evaluatedAt,
        matchingRule.ruleId
      );
    }

    return this.result(
      request.requestId,
      "AUTOMATIC",
      true,
      "POLICY_PERMITS_AUTOMATIC_PROCESSING_SUBJECT_TO_EXECUTION_CHECKS",
      evaluatedAt,
      matchingRule.ruleId
    );
  }

  addRule(rule: ApprovalRule): void {
    if (!rule.ruleId.trim() || rule.operations.length === 0) {
      throw new Error("A rule ID and at least one operation are required.");
    }

    if (this.rules.some((existing) => existing.ruleId === rule.ruleId)) {
      throw new Error(`Approval rule already exists: ${rule.ruleId}`);
    }

    this.rules.push({
      ...rule,
      operations: [...rule.operations]
    });
  }

  listRules(): ApprovalRule[] {
    return this.rules.map((rule) => ({
      ...rule,
      operations: [...rule.operations]
    }));
  }

  private meetsMinimumRisk(
    rule: ApprovalRule,
    risk: ApprovalRisk
  ): boolean {
    if (!rule.minimumRiskLevel) {
      return true;
    }

    return RISK_ORDER[risk] >= RISK_ORDER[rule.minimumRiskLevel];
  }

  private isValidRequest(request: ApprovalRequest): boolean {
    return Boolean(
      request &&
      typeof request.requestId === "string" &&
      request.requestId.trim() &&
      typeof request.operation === "string" &&
      request.operation.trim() &&
      typeof request.requesterIdentity === "string" &&
      request.requesterIdentity.trim() &&
      Number.isFinite(Date.parse(request.requestedAt)) &&
      Object.prototype.hasOwnProperty.call(RISK_ORDER, request.riskLevel) &&
      typeof request.identityVerified === "boolean" &&
      typeof request.delegationVerified === "boolean"
    );
  }

  private result(
    requestId: string,
    approvalType: ApprovalType,
    mayProceed: boolean,
    reason: string,
    evaluatedAt: string,
    matchedRule?: string
  ): ApprovalEvaluation {
    return {
      requestId,
      approvalType,
      mayProceed,
      reason,
      matchedRule,
      evaluatedAt
    };
  }
}
