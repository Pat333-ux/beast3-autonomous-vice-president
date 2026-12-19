
import { createHash, randomUUID } from "node:crypto";

export type TransactionType =
  | "EXPENSE"
  | "REIMBURSEMENT"
  | "VENDOR_PAYMENT"
  | "PROGRAM_ALLOCATION"
  | "REFUND"
  | "OTHER";

export type TransactionRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type TransactionReviewStatus =
  | "PENDING"
  | "CLEARED_FOR_AUTHORIZATION"
  | "HUMAN_REVIEW_REQUIRED"
  | "BLOCKED"
  | "REJECTED";

export interface FinancialTransaction {
  transactionId: string;
  externalReference?: string;
  requestId: string;
  requesterId: string;
  payee: string;
  department: string;
  type: TransactionType;
  amount: number;
  currency: string;
  description: string;
  budgetReference?: string;
  authorizationReference?: string;
  supportingDocumentReferences?: string[];
  submittedAt: string;
}

export interface TransactionReviewRecord {
  reviewId: string;
  transactionId: string;
  requestId: string;
  status: TransactionReviewStatus;
  risk: TransactionRisk;
  findings: string[];
  transactionFingerprint: string;
  reviewedAt: string;
  policyVersion: string;
}

export interface TransactionReviewConfig {
  enabled: boolean;
  requireBudgetReference: boolean;
  requireAuthorizationReference: boolean;
  requireSupportingDocuments: boolean;
  maximumTransactionAmount: number;
  highValueThreshold: number;
  criticalValueThreshold: number;
  allowedCurrencies: string[];
  blockedPayees: string[];
  duplicateWindowHours: number;
}

const DEFAULT_CONFIG: TransactionReviewConfig = {
  enabled: true,
  requireBudgetReference: true,
  requireAuthorizationReference: true,
  requireSupportingDocuments: true,
  maximumTransactionAmount: 0,
  highValueThreshold: 5000,
  criticalValueThreshold: 25000,
  allowedCurrencies: ["USD"],
  blockedPayees: [],
  duplicateWindowHours: 72
};

export class TransactionReview {
  private readonly config: TransactionReviewConfig;

  private readonly reviews = new Map<
    string,
    TransactionReviewRecord
  >();

  private readonly fingerprints = new Map<
    string,
    number
  >();

  private readonly policyVersion = "1.0.0";

  constructor(
    config: Partial<TransactionReviewConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      allowedCurrencies:
        config.allowedCurrencies ??
        DEFAULT_CONFIG.allowedCurrencies,
      blockedPayees:
        config.blockedPayees ??
        DEFAULT_CONFIG.blockedPayees
    };

    this.validateConfig();
  }

  review(
    transaction: FinancialTransaction
  ): TransactionReviewRecord {
    const findings: string[] = [];
    let risk: TransactionRisk = "LOW";

    if (!this.config.enabled) {
      return this.createRecord(
        transaction,
        "BLOCKED",
        "CRITICAL",
        ["Transaction review is disabled."]
      );
    }

    if (
      !transaction.transactionId.trim() ||
      !transaction.requestId.trim() ||
      !transaction.requesterId.trim()
    ) {
      return this.createRecord(
        transaction,
        "BLOCKED",
        "CRITICAL",
        ["Transaction, request, and requester IDs are required."]
      );
    }

    if (
      !Number.isFinite(transaction.amount) ||
      transaction.amount <= 0
    ) {
      return this.createRecord(
        transaction,
        "REJECTED",
        "HIGH",
        ["Transaction amount must be positive and finite."]
      );
    }

    if (
      !this.config.allowedCurrencies.includes(
        transaction.currency.toUpperCase()
      )
    ) {
      return this.createRecord(
        transaction,
        "BLOCKED",
        "HIGH",
        ["Transaction currency is not permitted."]
      );
    }

    const normalizedPayee = transaction.payee
      .trim()
      .toLowerCase();

    if (!normalizedPayee) {
      findings.push("Payee identification is missing.");
      risk = this.raiseRisk(risk, "HIGH");
    }

    if (
      this.config.blockedPayees
        .map((payee) => payee.toLowerCase())
        .includes(normalizedPayee)
    ) {
      return this.createRecord(
        transaction,
        "BLOCKED",
        "CRITICAL",
        ["Payee appears on the configured restricted-payee list."]
      );
    }

    if (
      !transaction.department.trim() ||
      !transaction.description.trim()
    ) {
      findings.push(
        "Department or transaction description is missing."
      );
      risk = this.raiseRisk(risk, "HIGH");
    }

    if (
      this.config.requireBudgetReference &&
      !transaction.budgetReference?.trim()
    ) {
      findings.push("Budget reference is missing.");
      risk = this.raiseRisk(risk, "HIGH");
    }

    if (
      this.config.requireAuthorizationReference &&
      !transaction.authorizationReference?.trim()
    ) {
      findings.push("Authorization reference is missing.");
      risk = this.raiseRisk(risk, "HIGH");
    }

    if (
      this.config.requireSupportingDocuments &&
      (!transaction.supportingDocumentReferences ||
        transaction.supportingDocumentReferences.length === 0)
    ) {
      findings.push("Supporting documentation is missing.");
      risk = this.raiseRisk(risk, "MEDIUM");
    }

    if (
      this.config.maximumTransactionAmount > 0 &&
      transaction.amount > this.config.maximumTransactionAmount
    ) {
      findings.push(
        "Transaction exceeds the configured maximum amount."
      );
      risk = "CRITICAL";
    }

    if (transaction.amount >= this.config.criticalValueThreshold) {
      findings.push(
        "Transaction exceeds the critical-value review threshold."
      );
      risk = "CRITICAL";
    } else if (
      transaction.amount >= this.config.highValueThreshold
    ) {
      findings.push(
        "Transaction exceeds the high-value review threshold."
      );
      risk = this.raiseRisk(risk, "HIGH");
    }

    const fingerprint = this.fingerprint(transaction);

    if (this.isDuplicate(fingerprint)) {
      return this.createRecord(
        transaction,
        "BLOCKED",
        "CRITICAL",
        [
          "Potential duplicate transaction detected.",
          "Independent financial reconciliation is required."
        ],
        fingerprint
      );
    }

    this.fingerprints.set(fingerprint, Date.now());

    if (risk === "CRITICAL") {
      return this.createRecord(
        transaction,
        "BLOCKED",
        risk,
        findings,
        fingerprint
      );
    }

    if (risk === "HIGH" || risk === "MEDIUM") {
      return this.createRecord(
        transaction,
        "HUMAN_REVIEW_REQUIRED",
        risk,
        findings,
        fingerprint
      );
    }

    return this.createRecord(
      transaction,
      "CLEARED_FOR_AUTHORIZATION",
      risk,
      [
        "No configured review exceptions were detected.",
        "This result is not payment authorization."
      ],
      fingerprint
    );
  }

  getReview(
    reviewId: string
  ): TransactionReviewRecord | undefined {
    const record = this.reviews.get(reviewId);
    return record ? { ...record, findings: [...record.findings] } : undefined;
  }

  listReviews(): TransactionReviewRecord[] {
    return [...this.reviews.values()]
      .map((record) => ({
        ...record,
        findings: [...record.findings]
      }))
      .sort(
        (a, b) =>
          Date.parse(b.reviewedAt) - Date.parse(a.reviewedAt)
      );
  }

  private fingerprint(
    transaction: FinancialTransaction
  ): string {
    const normalized = [
      transaction.requestId.trim(),
      transaction.payee.trim().toLowerCase(),
      transaction.amount.toFixed(2),
      transaction.currency.toUpperCase(),
      transaction.type,
      transaction.department.trim().toLowerCase(),
      transaction.budgetReference?.trim() ?? ""
    ].join("|");

    return createHash("sha256")
      .update(normalized)
      .digest("hex");
  }

  private isDuplicate(fingerprint: string): boolean {
    const submittedAt = this.fingerprints.get(fingerprint);

    if (submittedAt === undefined) {
      return false;
    }

    const windowMilliseconds =
      this.config.duplicateWindowHours * 60 * 60 * 1000;

    return Date.now() - submittedAt <= windowMilliseconds;
  }

  private createRecord(
    transaction: FinancialTransaction,
    status: TransactionReviewStatus,
    risk: TransactionRisk,
    findings: string[],
    fingerprint?: string
  ): TransactionReviewRecord {
    const record: TransactionReviewRecord = {
      reviewId: randomUUID(),
      transactionId: transaction.transactionId || "UNKNOWN",
      requestId: transaction.requestId || "UNKNOWN",
      status,
      risk,
      findings,
      transactionFingerprint:
        fingerprint ?? this.fingerprint(transaction),
      reviewedAt: new Date().toISOString(),
      policyVersion: this.policyVersion
    };

    this.reviews.set(record.reviewId, record);

    return record;
  }

  private raiseRisk(
    current: TransactionRisk,
    requested: TransactionRisk
  ): TransactionRisk {
    const levels: TransactionRisk[] = [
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

  private validateConfig(): void {
    const values = [
      this.config.highValueThreshold,
      this.config.criticalValueThreshold,
      this.config.maximumTransactionAmount
    ];

    if (values.some((value) => !Number.isFinite(value) || value < 0)) {
      throw new Error("Transaction thresholds must be nonnegative.");
    }

    if (
      this.config.criticalValueThreshold <
      this.config.highValueThreshold
    ) {
      throw new Error(
        "Critical threshold cannot be below high-value threshold."
      );
    }

    if (
      !Number.isInteger(this.config.duplicateWindowHours) ||
      this.config.duplicateWindowHours <= 0
    ) {
      throw new Error(
        "Duplicate detection window must be a positive integer."
      );
    }

    if (this.config.allowedCurrencies.length === 0) {
      throw new Error("At least one currency must be permitted.");
    }
  }
}
