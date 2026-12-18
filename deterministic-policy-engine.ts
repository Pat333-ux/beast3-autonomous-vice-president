export type PolicyDecision =
  | "ALLOW"
  | "DENY"
  | "HUMAN_APPROVAL_REQUIRED"
  | "ESCALATE";

export type RiskLevel =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface PolicyContext {
  requestId: string;
  operation: string;
  requesterIdentity: string;
  requestedAt: string;
  riskLevel: RiskLevel;
  delegationId?: string;
  requiresHumanApproval?: boolean;
  involvesFinancialActivity?: boolean;
  involvesSensitiveData?: boolean;
  involvesLegalCommitment?: boolean;
  involvesGovernanceChange?: boolean;
  involvesSecurityChange?: boolean;
}

export interface PolicyRule {
  ruleId: string;
  description: string;
  operations: string[];
  decision: PolicyDecision;
  priority: number;
  enabled: boolean;
  conditions?: Partial<{
    riskLevel: RiskLevel[];
    requiresHumanApproval: boolean;
    involvesFinancialActivity: boolean;
    involvesSensitiveData: boolean;
    involvesLegalCommitment: boolean;
    involvesGovernanceChange: boolean;
    involvesSecurityChange: boolean;
  }>;
}

export interface PolicyEvaluation {
  requestId: string;
  decision: PolicyDecision;
  approved: boolean;
  matchedRule?: string;
  reason: string;
  evaluatedAt: string;
  policyVersion: string;
}

export interface PolicyEngineOptions {
  policyVersion?: string;
  rules?: PolicyRule[];
}

const RESTRICTED_OPERATIONS = new Set([
  "FINANCIAL_TRANSFER",
  "VENDOR_PAYMENT",
  "EMPLOYEE_PAYMENT",
  "REIMBURSEMENT",
  "CONTRACT_EXECUTION",
  "LEGAL_COMMITMENT",
  "OWNERSHIP_CHANGE",
  "EXECUTIVE_APPOINTMENT",
  "GOVERNANCE_AMENDMENT",
  "PERMISSION_EXPANSION",
  "AUDIT_DISABLEMENT",
  "SECURITY_CONFIGURATION_CHANGE",
  "REPOSITORY_DELETION",
  "TREASURY_MOVEMENT",
  "TOKEN_MINTING",
  "TOKEN_BURNING"
]);

export class DeterministicPolicyEngine {
  private readonly policyVersion: string;
  private readonly rules: PolicyRule[];

  constructor(options: PolicyEngineOptions = {}) {
    this.policyVersion = options.policyVersion ?? "1.0.0";
    this.rules = [...(options.rules ?? [])].sort(
      (a, b) => b.priority - a.priority
    );
  }

  evaluate(context: PolicyContext): PolicyEvaluation {
    const evaluatedAt = new Date().toISOString();

    if (!this.isValidContext(context)) {
      return this.result(
        context.requestId,
        "DENY",
        "INVALID_POLICY_CONTEXT",
        evaluatedAt
      );
    }

    if (RESTRICTED_OPERATIONS.has(context.operation)) {
      return this.result(
        context.requestId,
        "HUMAN_APPROVAL_REQUIRED",
        "RESTRICTED_OPERATION_REQUIRES_VERIFIED_HUMAN_AUTHORIZATION",
        evaluatedAt
      );
    }

    if (
      context.involvesLegalCommitment ||
      context.involvesGovernanceChange ||
      context.involvesSecurityChange ||
      context.involvesFinancialActivity ||
      context.involvesSensitiveData ||
      context.requiresHumanApproval
    ) {
      return this.result(
        context.requestId,
        "HUMAN_APPROVAL_REQUIRED",
        "OPERATION_REQUIRES_HUMAN_REVIEW",
        evaluatedAt
      );
    }

    if (context.riskLevel === "CRITICAL") {
      return this.result(
        context.requestId,
        "DENY",
        "CRITICAL_RISK_OPERATIONS_ARE_BLOCKED",
        evaluatedAt
      );
    }

    if (context.riskLevel === "HIGH") {
      return this.result(
        context.requestId,
        "HUMAN_APPROVAL_REQUIRED",
        "HIGH_RISK_OPERATION_REQUIRES_HUMAN_APPROVAL",
        evaluatedAt
      );
    }

    for (const rule of this.rules) {
      if (!rule.enabled || !rule.operations.includes(context.operation)) {
        continue;
      }

      if (!this.matchesConditions(rule, context)) {
        continue;
      }

      return {
        requestId: context.requestId,
        decision: rule.decision,
        approved: rule.decision === "ALLOW",
        matchedRule: rule.ruleId,
        reason: rule.description,
        evaluatedAt,
        policyVersion: this.policyVersion
      };
    }

    return this.result(
      context.requestId,
      "DENY",
      "NO_EXPLICIT_POLICY_RULE_MATCHED_DEFAULT_DENY",
      evaluatedAt
    );
  }

  addRule(rule: PolicyRule): void {
    if (!rule.ruleId.trim()) {
      throw new Error("Policy rule ID is required.");
    }

    if (!rule.operations.length) {
      throw new Error("Policy rule must specify at least one operation.");
    }

    if (this.rules.some((existing) => existing.ruleId === rule.ruleId)) {
      throw new Error(`Policy rule already exists: ${rule.ruleId}`);
    }

    this.rules.push({ ...rule });
    this.rules.sort((a, b) => b.priority - a.priority);
  }

  removeRule(ruleId: string): boolean {
    const index = this.rules.findIndex((rule) => rule.ruleId === ruleId);

    if (index === -1) {
      return false;
    }

    this.rules.splice(index, 1);
    return true;
  }

  listRules(): PolicyRule[] {
    return this.rules.map((rule) => ({
      ...rule,
      operations: [...rule.operations],
      conditions: rule.conditions ? { ...rule.conditions } : undefined
    }));
  }

  getPolicyVersion(): string {
    return this.policyVersion;
  }

  private matchesConditions(
    rule: PolicyRule,
    context: PolicyContext
  ): boolean {
    const conditions = rule.conditions;

    if (!conditions) {
      return true;
    }

    if (
      conditions.riskLevel &&
      !conditions.riskLevel.includes(context.riskLevel)
    ) {
      return false;
    }

    const booleanKeys = [
      "requiresHumanApproval",
      "involvesFinancialActivity",
      "involvesSensitiveData",
      "involvesLegalCommitment",
      "involvesGovernanceChange",
      "involvesSecurityChange"
    ] as const;

    for (const key of booleanKeys) {
      if (
        conditions[key] !== undefined &&
        conditions[key] !== context[key]
      ) {
        return false;
      }
    }

    return true;
  }

  private isValidContext(context: PolicyContext): boolean {
    return Boolean(
      context &&
      typeof context.requestId === "string" &&
      context.requestId.trim() &&
      typeof context.operation === "string" &&
      context.operation.trim() &&
      typeof context.requesterIdentity === "string" &&
      context.requesterIdentity.trim() &&
      typeof context.requestedAt === "string" &&
      Number.isFinite(Date.parse(context.requestedAt)) &&
      ["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(context.riskLevel)
    );
  }

  private result(
    requestId: string,
    decision: PolicyDecision,
    reason: string,
    evaluatedAt: string
  ): PolicyEvaluation {
    return {
      requestId,
      decision,
      approved: false,
      reason,
      evaluatedAt,
      policyVersion: this.policyVersion
    };
  }
}
