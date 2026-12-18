export type ConflictSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type ConflictType =
  | "POLICY_CONFLICT"
  | "AUTHORITY_CONFLICT"
  | "DELEGATION_CONFLICT"
  | "IDENTITY_CONFLICT"
  | "APPROVAL_CONFLICT"
  | "SUCCESSION_CONFLICT"
  | "VERSION_CONFLICT"
  | "DATA_INTEGRITY_CONFLICT";

export type ConflictResolution =
  | "ACCEPT_HIGHER_PRIORITY_RULE"
  | "REQUIRE_HUMAN_REVIEW"
  | "SUSPEND_OPERATION"
  | "DENY_OPERATION";

export interface ConflictRule {
  ruleId: string;
  policyId: string;
  priority: number;
  decision: string;
  authorityVerified: boolean;
  policyVersion: string;
  enabled: boolean;
}

export interface ConflictReport {
  conflictId: string;
  conflictType: ConflictType;
  severity: ConflictSeverity;
  description: string;
  affectedOperation: string;
  involvedRules: string[];
  detectedAt: string;
}

export interface ConflictEvaluation {
  conflictId: string;
  resolution: ConflictResolution;
  selectedRuleId?: string;
  reason: string;
  requiresHumanReview: boolean;
  evaluatedAt: string;
}

export class ConflictResolutionEngine {
  evaluate(
    conflict: ConflictReport,
    rules: ConflictRule[]
  ): ConflictEvaluation {
    const evaluatedAt = new Date().toISOString();

    if (!this.isValidConflict(conflict)) {
      return this.result(
        conflict?.conflictId ?? "UNKNOWN",
        "SUSPEND_OPERATION",
        "INVALID_CONFLICT_REPORT",
        true,
        evaluatedAt
      );
    }

    if (!Array.isArray(rules) || rules.length === 0) {
      return this.result(
        conflict.conflictId,
        "SUSPEND_OPERATION",
        "NO_RULES_AVAILABLE_FOR_CONFLICT_RESOLUTION",
        true,
        evaluatedAt
      );
    }

    if (conflict.severity === "CRITICAL") {
      return this.result(
        conflict.conflictId,
        "SUSPEND_OPERATION",
        "CRITICAL_CONFLICT_REQUIRES_IMMEDIATE_SUSPENSION",
        true,
        evaluatedAt
      );
    }

    if (
      conflict.conflictType === "IDENTITY_CONFLICT" ||
      conflict.conflictType === "AUTHORITY_CONFLICT" ||
      conflict.conflictType === "SUCCESSION_CONFLICT" ||
      conflict.conflictType === "DATA_INTEGRITY_CONFLICT"
    ) {
      return this.result(
        conflict.conflictId,
        "SUSPEND_OPERATION",
        "TRUST_OR_AUTHORITY_CONFLICT_CANNOT_BE_RESOLVED_AUTOMATICALLY",
        true,
        evaluatedAt
      );
    }

    const matchingRules = rules
      .filter(
        (rule) =>
          rule.enabled &&
          conflict.involvedRules.includes(rule.ruleId)
      )
      .sort((a, b) => b.priority - a.priority);

    if (matchingRules.length === 0) {
      return this.result(
        conflict.conflictId,
        "DENY_OPERATION",
        "NO_ENABLED_MATCHING_RULES_FOUND",
        true,
        evaluatedAt
      );
    }

    const highestPriority = matchingRules[0].priority;

    const highestPriorityRules = matchingRules.filter(
      (rule) => rule.priority === highestPriority
    );

    if (highestPriorityRules.length !== 1) {
      return this.result(
        conflict.conflictId,
        "REQUIRE_HUMAN_REVIEW",
        "MULTIPLE_RULES_HAVE_EQUAL_PRIORITY",
        true,
        evaluatedAt
      );
    }

    const selectedRule = highestPriorityRules[0];

    if (!selectedRule.authorityVerified) {
      return this.result(
        conflict.conflictId,
        "SUSPEND_OPERATION",
        "SELECTED_RULE_AUTHORITY_IS_NOT_VERIFIED",
        true,
        evaluatedAt
      );
    }

    if (
      conflict.conflictType === "APPROVAL_CONFLICT" ||
      conflict.conflictType === "DELEGATION_CONFLICT" ||
      conflict.conflictType === "VERSION_CONFLICT"
    ) {
      return this.result(
        conflict.conflictId,
        "REQUIRE_HUMAN_REVIEW",
        "GOVERNANCE_OR_APPROVAL_CONFLICT_REQUIRES_REVIEW",
        true,
        evaluatedAt
      );
    }

    if (conflict.severity === "HIGH") {
      return this.result(
        conflict.conflictId,
        "REQUIRE_HUMAN_REVIEW",
        "HIGH_SEVERITY_CONFLICT_REQUIRES_REVIEW",
        true,
        evaluatedAt
      );
    }

    return {
      conflictId: conflict.conflictId,
      resolution: "ACCEPT_HIGHER_PRIORITY_RULE",
      selectedRuleId: selectedRule.ruleId,
      reason: "UNIQUE_AUTHORIZED_HIGHER_PRIORITY_RULE_SELECTED",
      requiresHumanReview: false,
      evaluatedAt
    };
  }

  private isValidConflict(conflict: ConflictReport): boolean {
    const types: ConflictType[] = [
      "POLICY_CONFLICT",
      "AUTHORITY_CONFLICT",
      "DELEGATION_CONFLICT",
      "IDENTITY_CONFLICT",
      "APPROVAL_CONFLICT",
      "SUCCESSION_CONFLICT",
      "VERSION_CONFLICT",
      "DATA_INTEGRITY_CONFLICT"
    ];

    const severities: ConflictSeverity[] = [
      "LOW",
      "MEDIUM",
      "HIGH",
      "CRITICAL"
    ];

    return Boolean(
      conflict &&
      conflict.conflictId?.trim() &&
      types.includes(conflict.conflictType) &&
      severities.includes(conflict.severity) &&
      conflict.description?.trim() &&
      conflict.affectedOperation?.trim() &&
      Array.isArray(conflict.involvedRules) &&
      Number.isFinite(Date.parse(conflict.detectedAt))
    );
  }

  private result(
    conflictId: string,
    resolution: ConflictResolution,
    reason: string,
    requiresHumanReview: boolean,
    evaluatedAt: string
  ): ConflictEvaluation {
    return {
      conflictId,
      resolution,
      reason,
      requiresHumanReview,
      evaluatedAt
    };
  }
}
