
import { randomUUID } from "node:crypto";

export type SpendingAuthorityLevel =
  | "EXECUTIVE_GOVERNING_OFFICER"
  | "DELEGATED_EXECUTIVE"
  | "DEPARTMENT_DIRECTOR"
  | "FINANCE_REVIEWER";

export type SpendingAuthorizationStatus =
  | "PENDING"
  | "AUTHORIZED"
  | "REJECTED"
  | "REVOKED"
  | "EXPIRED";

export interface SpendingAuthorizationRequest {
  requestId: string;
  requesterId: string;
  approverId: string;
  approverLevel: SpendingAuthorityLevel;
  amount: number;
  currency: string;
  department: string;
  category: string;
  budgetReference: string;
  delegationReference?: string;
  humanApprovalVerified: boolean;
  submittedAt: string;
}

export interface SpendingAuthority {
  actorId: string;
  level: SpendingAuthorityLevel;
  departments: string[];
  categories: string[];
  maximumAmount: number;
  active: boolean;
  validFrom: string;
  validUntil?: string;
}

export interface SpendingAuthorizationRecord {
  authorizationId: string;
  requestId: string;
  requesterId: string;
  approverId: string;
  amount: number;
  currency: string;
  department: string;
  status: SpendingAuthorizationStatus;
  authorityReference: string;
  delegationReference?: string;
  reason: string;
  createdAt: string;
  expiresAt: string;
}

export interface SpendingAuthorizationResult {
  approved: boolean;
  record?: SpendingAuthorizationRecord;
  reasons: string[];
}

export interface SpendingAuthorizationConfig {
  enabled: boolean;
  authorizationLifetimeMinutes: number;
  requireHumanApproval: boolean;
  allowSelfApproval: boolean;
  allowedCurrencies: string[];
}

const DEFAULT_CONFIG: SpendingAuthorizationConfig = {
  enabled: true,
  authorizationLifetimeMinutes: 60,
  requireHumanApproval: true,
  allowSelfApproval: false,
  allowedCurrencies: ["USD"]
};

export class SpendingAuthorization {
  private readonly authorities = new Map<
    string,
    SpendingAuthority
  >();

  private readonly records = new Map<
    string,
    SpendingAuthorizationRecord
  >();

  private readonly config: SpendingAuthorizationConfig;

  constructor(
    config: Partial<SpendingAuthorizationConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      allowedCurrencies:
        config.allowedCurrencies ??
        DEFAULT_CONFIG.allowedCurrencies
    };

    this.validateConfig();
  }

  registerAuthority(authority: SpendingAuthority): void {
    if (!authority.actorId.trim()) {
      throw new Error("Authority actor ID is required.");
    }

    if (
      !Number.isFinite(authority.maximumAmount) ||
      authority.maximumAmount < 0
    ) {
      throw new Error("Authority spending limit is invalid.");
    }

    if (authority.departments.length === 0) {
      throw new Error(
        "Authority must have at least one department scope."
      );
    }

    const start = Date.parse(authority.validFrom);
    const end = authority.validUntil
      ? Date.parse(authority.validUntil)
      : Number.POSITIVE_INFINITY;

    if (
      !Number.isFinite(start) ||
      end <= start
    ) {
      throw new Error("Authority validity period is invalid.");
    }

    this.authorities.set(authority.actorId, {
      ...authority,
      departments: [...authority.departments],
      categories: [...authority.categories]
    });
  }

  authorize(
    request: SpendingAuthorizationRequest
  ): SpendingAuthorizationResult {
    const reasons: string[] = [];

    if (!this.config.enabled) {
      return {
        approved: false,
        reasons: ["Spending authorization is disabled."]
      };
    }

    if (
      !request.requestId.trim() ||
      !request.requesterId.trim() ||
      !request.approverId.trim()
    ) {
      return {
        approved: false,
        reasons: ["Request, requester, and approver IDs are required."]
      };
    }

    if (
      !Number.isFinite(request.amount) ||
      request.amount <= 0
    ) {
      return {
        approved: false,
        reasons: ["A valid positive spending amount is required."]
      };
    }

    if (
      !this.config.allowedCurrencies.includes(
        request.currency.toUpperCase()
      )
    ) {
      return {
        approved: false,
        reasons: ["Currency is not authorized."]
      };
    }

    if (
      !this.config.allowSelfApproval &&
      request.requesterId === request.approverId
    ) {
      return {
        approved: false,
        reasons: ["Self-approval is prohibited."]
      };
    }

    if (
      this.config.requireHumanApproval &&
      !request.humanApprovalVerified
    ) {
      return {
        approved: false,
        reasons: [
          "Verified human approval is required."
        ]
      };
    }

    const authority = this.authorities.get(
      request.approverId
    );

    if (!authority || !authority.active) {
      return {
        approved: false,
        reasons: ["Approver has no active registered authority."]
      };
    }

    if (authority.level !== request.approverLevel) {
      return {
        approved: false,
        reasons: ["Approver authority level does not match registry."]
      };
    }

    const now = Date.now();
    const validFrom = Date.parse(authority.validFrom);
    const validUntil = authority.validUntil
      ? Date.parse(authority.validUntil)
      : Number.POSITIVE_INFINITY;

    if (
      !Number.isFinite(validFrom) ||
      now < validFrom ||
      now >= validUntil
    ) {
      return {
        approved: false,
        reasons: ["Approver authority is outside its validity period."]
      };
    }

    if (!authority.departments.includes(request.department)) {
      reasons.push("Department is outside delegated authority.");
    }

    if (
      authority.categories.length > 0 &&
      !authority.categories.includes(request.category)
    ) {
      reasons.push("Expense category is outside delegated authority.");
    }

    if (request.amount > authority.maximumAmount) {
      reasons.push("Expense exceeds the approver's spending limit.");
    }

    if (!request.budgetReference.trim()) {
      reasons.push("Budget reference is required.");
    }

    if (reasons.length > 0) {
      return { approved: false, reasons };
    }

    const createdAt = new Date(now).toISOString();
    const expiresAt = new Date(
      now +
      this.config.authorizationLifetimeMinutes * 60_000
    ).toISOString();

    const record: SpendingAuthorizationRecord = {
      authorizationId: randomUUID(),
      requestId: request.requestId,
      requesterId: request.requesterId,
      approverId: request.approverId,
      amount: request.amount,
      currency: request.currency.toUpperCase(),
      department: request.department,
      status: "AUTHORIZED",
      authorityReference: request.approverId,
      delegationReference: request.delegationReference,
      reason: "Spending authorization passed configured checks.",
      createdAt,
      expiresAt
    };

    this.records.set(record.authorizationId, record);

    return {
      approved: true,
      record,
      reasons: [
        "Authorization passed configured policy checks.",
        "This record does not execute or settle payment.",
        "Production requires cryptographic verification and durable storage."
      ]
    };
  }

  getAuthorization(
    authorizationId: string
  ): SpendingAuthorizationRecord | undefined {
    const record = this.records.get(authorizationId);

    if (!record) return undefined;

    this.expireIfNecessary(record);

    return { ...record };
  }

  revoke(
    authorizationId: string,
    reason: string
  ): boolean {
    const record = this.records.get(authorizationId);

    if (!record || record.status !== "AUTHORIZED") {
      return false;
    }

    if (!reason.trim()) {
      throw new Error("Revocation reason is required.");
    }

    record.status = "REVOKED";
    record.reason = reason;

    return true;
  }

  validateForExecution(
    authorizationId: string,
    requestId: string,
    amount: number,
    currency: string
  ): boolean {
    const record = this.records.get(authorizationId);

    if (!record) return false;

    this.expireIfNecessary(record);

    return (
      record.status === "AUTHORIZED" &&
      record.requestId === requestId &&
      record.amount === amount &&
      record.currency === currency.toUpperCase() &&
      Date.now() < Date.parse(record.expiresAt)
    );
  }

  private expireIfNecessary(
    record: SpendingAuthorizationRecord
  ): void {
    if (
      record.status === "AUTHORIZED" &&
      Date.now() >= Date.parse(record.expiresAt)
    ) {
      record.status = "EXPIRED";
      record.reason = "Authorization validity period expired.";
    }
  }

  private validateConfig(): void {
    if (
      !Number.isInteger(
        this.config.authorizationLifetimeMinutes
      ) ||
      this.config.authorizationLifetimeMinutes <= 0
    ) {
      throw new Error(
        "Authorization lifetime must be a positive integer."
      );
    }

    if (this.config.allowedCurrencies.length === 0) {
      throw new Error(
        "At least one allowed currency is required."
      );
    }
  }
}
