
export type ExpenseCategory =
  | "PROGRAM_OPERATIONS"
  | "ADMINISTRATION"
  | "TECHNOLOGY"
  | "TRAVEL"
  | "SUPPLIES"
  | "PROFESSIONAL_SERVICES"
  | "EMERGENCY"
  | "OTHER";

export type ExpenseRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type ExpenseDecision =
  | "ELIGIBLE_FOR_REVIEW"
  | "HUMAN_APPROVAL_REQUIRED"
  | "BLOCKED"
  | "REJECTED";

export interface ExpenseRequest {
  requestId: string;
  requesterId: string;
  department: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  currency: string;
  vendor: string;
  budgetReference?: string;
  emergency?: boolean;
  submittedAt: string;
}

export interface ExpensePolicyResult {
  requestId: string;
  decision: ExpenseDecision;
  risk: ExpenseRisk;
  reasons: string[];
  evaluatedAt: string;
  policyVersion: string;
}

export interface ExpensePolicyConfig {
  enabled: boolean;
  automaticApprovalEnabled: boolean;
  maximumAutomaticReviewAmount: number;
  maximumSingleExpenseAmount: number;
  allowedCurrencies: string[];
  restrictedCategories: ExpenseCategory[];
  requireBudgetReference: boolean;
  requireVendor: boolean;
}

const DEFAULT_CONFIG: ExpensePolicyConfig = {
  enabled: true,
  automaticApprovalEnabled: false,
  maximumAutomaticReviewAmount: 0,
  maximumSingleExpenseAmount: 0,
  allowedCurrencies: ["USD"],
  restrictedCategories: ["EMERGENCY", "OTHER"],
  requireBudgetReference: true,
  requireVendor: true
};

export class ExpensePolicy {
  private readonly config: ExpensePolicyConfig;
  private readonly policyVersion = "1.0.0";

  constructor(config: Partial<ExpensePolicyConfig> = {}) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      allowedCurrencies:
        config.allowedCurrencies ??
        DEFAULT_CONFIG.allowedCurrencies,
      restrictedCategories:
        config.restrictedCategories ??
        DEFAULT_CONFIG.restrictedCategories
    };

    this.validateConfiguration();
  }

  evaluate(request: ExpenseRequest): ExpensePolicyResult {
    const reasons: string[] = [];
    let risk: ExpenseRisk = "LOW";

    if (!this.config.enabled) {
      return this.result(
        request.requestId,
        "BLOCKED",
        "CRITICAL",
        ["Expense policy is disabled."]
      );
    }

    if (!request.requestId || !request.requesterId) {
      return this.result(
        request.requestId || "UNKNOWN",
        "BLOCKED",
        "CRITICAL",
        ["Request and requester identifiers are required."]
      );
    }

    if (
      !Number.isFinite(request.amount) ||
      request.amount <= 0
    ) {
      return this.result(
        request.requestId,
        "REJECTED",
        "HIGH",
        ["Expense amount must be a positive finite number."]
      );
    }

    if (
      !this.config.allowedCurrencies.includes(
        request.currency.toUpperCase()
      )
    ) {
      return this.result(
        request.requestId,
        "BLOCKED",
        "HIGH",
        ["Currency is not permitted by the current expense policy."]
      );
    }

    if (
      this.config.requireVendor &&
      !request.vendor.trim()
    ) {
      reasons.push("A vendor must be identified.");
      risk = "HIGH";
    }

    if (
      this.config.requireBudgetReference &&
      !request.budgetReference?.trim()
    ) {
      reasons.push("A valid budget reference is required.");
      risk = "HIGH";
    }

    if (
      !request.department.trim() ||
      !request.description.trim()
    ) {
      reasons.push(
        "Department and expense description are required."
      );
      risk = "HIGH";
    }

    if (
      this.config.restrictedCategories.includes(
        request.category
      )
    ) {
      reasons.push(
        "This expense category requires additional human review."
      );
      risk = this.raiseRisk(risk, "HIGH");
    }

    if (request.emergency) {
      reasons.push(
        "Emergency expenses require designated human authorization."
      );
      risk = "CRITICAL";
    }

    if (
      this.config.maximumSingleExpenseAmount > 0 &&
      request.amount >
        this.config.maximumSingleExpenseAmount
    ) {
      reasons.push(
        "Expense exceeds the configured single-expense ceiling."
      );
      risk = "CRITICAL";
    }

    if (reasons.length > 0) {
      return this.result(
        request.requestId,
        risk === "CRITICAL" ? "BLOCKED" : "HUMAN_APPROVAL_REQUIRED",
        risk,
        reasons
      );
    }

    if (!this.config.automaticApprovalEnabled) {
      return this.result(
        request.requestId,
        "HUMAN_APPROVAL_REQUIRED",
        risk,
        [
          "Expense passed preliminary policy checks.",
          "Human approval remains mandatory.",
          "Policy evaluation does not authorize payment."
        ]
      );
    }

    if (
      request.amount >
      this.config.maximumAutomaticReviewAmount
    ) {
      return this.result(
        request.requestId,
        "HUMAN_APPROVAL_REQUIRED",
        "MEDIUM",
        ["Expense exceeds the automatic-review threshold."]
      );
    }

    return this.result(
      request.requestId,
      "ELIGIBLE_FOR_REVIEW",
      risk,
      [
        "Expense passed configured preliminary checks.",
        "Separate authorization and budget verification are required.",
        "This result does not authorize payment."
      ]
    );
  }

  private result(
    requestId: string,
    decision: ExpenseDecision,
    risk: ExpenseRisk,
    reasons: string[]
  ): ExpensePolicyResult {
    return {
      requestId,
      decision,
      risk,
      reasons,
      evaluatedAt: new Date().toISOString(),
      policyVersion: this.policyVersion
    };
  }

  private raiseRisk(
    current: ExpenseRisk,
    requested: ExpenseRisk
  ): ExpenseRisk {
    const levels: ExpenseRisk[] = [
      "LOW",
      "MEDIUM",
      "HIGH",
      "CRITICAL"
    ];

    return levels.indexOf(requested) >
      levels.indexOf(current)
      ? requested
      : current;
  }

  private validateConfiguration(): void {
    if (
      this.config.maximumAutomaticReviewAmount < 0 ||
      this.config.maximumSingleExpenseAmount < 0
    ) {
      throw new Error(
        "Expense policy thresholds cannot be negative."
      );
    }

    if (this.config.allowedCurrencies.length === 0) {
      throw new Error(
        "At least one permitted currency must be configured."
      );
    }
  }
}
