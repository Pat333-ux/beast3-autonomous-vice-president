
import {
  type DecisionCategory,
  type DecisionPriority,
} from "./decision-types";

export type ExecutiveRole =
  | "executive_governing_officer"
  | "president"
  | "vice_president"
  | "finance_officer"
  | "compliance_officer"
  | "program_director"
  | "technology_administrator"
  | "independent_reviewer";

export interface DelegatedAuthority {
  id: string;
  officerId: string;
  role: ExecutiveRole;
  permittedCategories: DecisionCategory[];
  maximumFinancialAmount?: number;
  currency?: string;
  validFrom: string;
  validUntil: string;
  revokedAt?: string;
  delegationReference: string;
  independentlyVerified: boolean;
}

export interface AuthorizationPolicyInput {
  decisionId: string;
  category: DecisionCategory;
  priority: DecisionPriority;
  requestedBy: string;
  reviewerId: string;
  reviewerRole: ExecutiveRole;
  authority?: DelegatedAuthority;
  financialAmount?: number;
  currency?: string;
  requiresIndependentReview?: boolean;
}

export interface AuthorizationPolicyResult {
  permitted: boolean;
  decisionId: string;
  requiredApprovals: number;
  reasons: string[];
  restrictions: string[];
  evaluatedAt: string;
}

export interface AuthorizationPolicyOptions {
  clock?: () => Date;
  minimumApprovals?: Partial<
    Record<DecisionCategory, number>
  >;
}

const CATEGORY_APPROVALS: Record<
  DecisionCategory,
  number
> = {
  administrative_operations: 1,
  program_coordination: 1,
  resource_allocation: 2,
  compliance_risk: 2,
  financial_review: 2,
  personnel_administration: 2,
  technology_operations: 1,
  governance: 2,
  legal_regulatory: 2,
  emergency_coordination: 1,
};

const RESERVED_CATEGORIES: DecisionCategory[] = [
  "governance",
  "legal_regulatory",
];

const FINANCIAL_APPROVER_ROLES: ExecutiveRole[] = [
  "executive_governing_officer",
  "finance_officer",
];

const ROLE_CATEGORY_ACCESS: Record<
  ExecutiveRole,
  DecisionCategory[]
> = {
  executive_governing_officer: [
    "administrative_operations",
    "program_coordination",
    "resource_allocation",
    "compliance_risk",
    "financial_review",
    "personnel_administration",
    "technology_operations",
    "governance",
    "legal_regulatory",
    "emergency_coordination",
  ],
  president: [
    "administrative_operations",
    "program_coordination",
    "resource_allocation",
    "compliance_risk",
    "financial_review",
    "personnel_administration",
    "technology_operations",
    "emergency_coordination",
  ],
  vice_president: [
    "administrative_operations",
    "program_coordination",
    "technology_operations",
    "emergency_coordination",
  ],
  finance_officer: [
    "financial_review",
    "resource_allocation",
  ],
  compliance_officer: [
    "compliance_risk",
    "legal_regulatory",
  ],
  program_director: [
    "program_coordination",
    "resource_allocation",
    "emergency_coordination",
  ],
  technology_administrator: [
    "technology_operations",
  ],
  independent_reviewer: [],
};

function isIsoDate(value: string): boolean {
  return (
    !Number.isNaN(Date.parse(value)) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  );
}

function hasValidAuthority(
  authority: DelegatedAuthority,
  input: AuthorizationPolicyInput,
  now: Date,
): boolean {
  if (
    authority.officerId !== input.reviewerId ||
    authority.role !== input.reviewerRole ||
    !authority.independentlyVerified ||
    !authority.permittedCategories.includes(input.category) ||
    !isIsoDate(authority.validFrom) ||
    !isIsoDate(authority.validUntil)
  ) {
    return false;
  }

  const validFrom = Date.parse(authority.validFrom);
  const validUntil = Date.parse(authority.validUntil);

  if (
    now.getTime() < validFrom ||
    now.getTime() > validUntil
  ) {
    return false;
  }

  if (
    authority.revokedAt !== undefined &&
    isIsoDate(authority.revokedAt) &&
    Date.parse(authority.revokedAt) <= now.getTime()
  ) {
    return false;
  }

  if (
    input.financialAmount !== undefined &&
    authority.maximumFinancialAmount !== undefined &&
    input.financialAmount > authority.maximumFinancialAmount
  ) {
    return false;
  }

  if (
    input.financialAmount !== undefined &&
    authority.maximumFinancialAmount === undefined
  ) {
    return false;
  }

  if (
    input.currency !== undefined &&
    authority.currency !== undefined &&
    input.currency !== authority.currency
  ) {
    return false;
  }

  return true;
}

export class DecisionAuthorizationPolicy {
  private readonly clock: () => Date;
  private readonly minimumApprovals: Partial<
    Record<DecisionCategory, number>
  >;

  public constructor(
    options: AuthorizationPolicyOptions = {},
  ) {
    this.clock = options.clock ?? (() => new Date());
    this.minimumApprovals =
      options.minimumApprovals ?? {};
  }

  public evaluate(
    input: AuthorizationPolicyInput,
  ): AuthorizationPolicyResult {
    const now = this.clock();
    const reasons: string[] = [];
    const restrictions: string[] = [];

    if (Number.isNaN(now.getTime())) {
      throw new Error(
        "Authorization policy clock returned an invalid date.",
      );
    }

    const requiredApprovals =
      this.minimumApprovals[input.category] ??
      CATEGORY_APPROVALS[input.category];

    const roleCategories =
      ROLE_CATEGORY_ACCESS[input.reviewerRole];

    if (!roleCategories) {
      reasons.push("Reviewer role is not recognized.");
    } else if (
      !roleCategories.includes(input.category)
    ) {
      reasons.push(
        "Reviewer role does not have access to this decision category.",
      );
    }

    if (input.reviewerId === input.requestedBy) {
      reasons.push(
        "Separation of duties prohibits a requester from authorizing their own decision.",
      );
    }

    if (
      RESERVED_CATEGORIES.includes(input.category)
    ) {
      restrictions.push(
        "Reserved legal and governance decisions require applicable formal human authority.",
      );

      if (
        input.reviewerRole !==
        "executive_governing_officer"
      ) {
        reasons.push(
          "This category requires an authorized governing officer under this policy configuration.",
        );
      }
    }

    if (
      input.category === "financial_review" ||
      input.category === "resource_allocation"
    ) {
      if (
        !FINANCIAL_APPROVER_ROLES.includes(
          input.reviewerRole,
        )
      ) {
        reasons.push(
          "Financial or resource allocation decisions require an approved financial authority role.",
        );
      }
    }

    if (
      input.priority === "critical" ||
      input.priority === "high"
    ) {
      restrictions.push(
        "High-impact decisions require documented review and escalation.",
      );
    }

    if (input.requiresIndependentReview) {
      restrictions.push(
        "A separate independent reviewer must participate before authorization.",
      );
    }

    if (
      input.financialAmount !== undefined &&
      (
        !Number.isFinite(input.financialAmount) ||
        input.financialAmount < 0
      )
    ) {
      reasons.push(
        "Financial amount must be a valid non-negative number.",
      );
    }

    if (
      input.financialAmount !== undefined &&
      !input.currency
    ) {
      reasons.push(
        "Financial decisions must identify their currency.",
      );
    }

    if (!input.authority) {
      reasons.push(
        "No independently verified delegated authority was supplied.",
      );
    } else if (
      !hasValidAuthority(
        input.authority,
        input,
        now,
      )
    ) {
      reasons.push(
        "Delegated authority is missing, expired, revoked, mismatched, or outside its permitted scope.",
      );
    }

    if (requiredApprovals > 1) {
      restrictions.push(
        `This decision requires at least ${requiredApprovals} distinct approvals.`,
      );
    }

    const permitted = reasons.length === 0;

    return {
      permitted,
      decisionId: input.decisionId,
      requiredApprovals,
      reasons,
      restrictions,
      evaluatedAt: now.toISOString(),
    };
  }
}

export function createDecisionAuthorizationPolicy(
  options: AuthorizationPolicyOptions = {},
): DecisionAuthorizationPolicy {
  return new DecisionAuthorizationPolicy(options);
}
