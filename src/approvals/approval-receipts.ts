
import { createHash } from "node:crypto";

export type ApprovalReceiptDecision =
  | "APPROVED"
  | "REJECTED"
  | "AUTO_APPROVED"
  | "REVOKED"
  | "EXPIRED";

export interface ApprovalReceiptInput {
  approvalId: string;
  requestId: string;
  requesterId: string;
  approverId: string;
  decision: ApprovalReceiptDecision;
  operation: string;
  reason: string;
  policyVersion: string;
  authorizationReference: string;
  timestamp?: string;
}

export interface ApprovalReceipt {
  receiptId: string;
  approvalId: string;
  requestId: string;
  requesterId: string;
  approverId: string;
  decision: ApprovalReceiptDecision;
  operation: string;
  reason: string;
  policyVersion: string;
  authorizationReference: string;
  timestamp: string;
  previousReceiptHash: string | null;
  receiptHash: string;
}

export class ApprovalReceipts {
  private readonly receipts = new Map<
    string,
    ApprovalReceipt
  >();

  private readonly requestIndex = new Map<
    string,
    string[]
  >();

  private lastReceiptHash: string | null = null;

  create(
    input: ApprovalReceiptInput
  ): ApprovalReceipt {
    this.validate(input);

    const receiptId =
      `APR-${input.approvalId}-${this.receipts.size + 1}`;

    if (this.receipts.has(receiptId)) {
      throw new Error("Receipt identifier already exists.");
    }

    const timestamp = input.timestamp
      ? new Date(input.timestamp).toISOString()
      : new Date().toISOString();

    const previousReceiptHash = this.lastReceiptHash;

    const receiptData = {
      receiptId,
      approvalId: input.approvalId,
      requestId: input.requestId,
      requesterId: input.requesterId,
      approverId: input.approverId,
      decision: input.decision,
      operation: input.operation,
      reason: input.reason,
      policyVersion: input.policyVersion,
      authorizationReference: input.authorizationReference,
      timestamp,
      previousReceiptHash
    };

    const receiptHash = this.hash(receiptData);

    const receipt: ApprovalReceipt = {
      ...receiptData,
      receiptHash
    };

    this.receipts.set(receiptId, receipt);

    const requestReceipts =
      this.requestIndex.get(input.requestId) ?? [];

    requestReceipts.push(receiptId);

    this.requestIndex.set(
      input.requestId,
      requestReceipts
    );

    this.lastReceiptHash = receiptHash;

    return { ...receipt };
  }

  get(receiptId: string): ApprovalReceipt | undefined {
    const receipt = this.receipts.get(receiptId);

    return receipt ? { ...receipt } : undefined;
  }

  getByRequest(
    requestId: string
  ): ApprovalReceipt[] {
    const receiptIds =
      this.requestIndex.get(requestId) ?? [];

    return receiptIds
      .map(id => this.receipts.get(id))
      .filter(
        (receipt): receipt is ApprovalReceipt =>
          receipt !== undefined
      )
      .map(receipt => ({ ...receipt }));
  }

  getAll(): ApprovalReceipt[] {
    return [...this.receipts.values()]
      .map(receipt => ({ ...receipt }));
  }

  verify(receiptId: string): boolean {
    const receipt = this.receipts.get(receiptId);

    if (!receipt) {
      return false;
    }

    const {
      receiptHash,
      ...receiptData
    } = receipt;

    return this.hash(receiptData) === receiptHash;
  }

  verifyChain(): {
    valid: boolean;
    checked: number;
    invalidReceiptIds: string[];
  } {
    let previousHash: string | null = null;

    const invalidReceiptIds: string[] = [];

    const orderedReceipts = [
      ...this.receipts.values()
    ];

    for (const receipt of orderedReceipts) {
      const {
        receiptHash,
        ...receiptData
      } = receipt;

      const expectedHash = this.hash(receiptData);

      const valid =
        receipt.previousReceiptHash === previousHash &&
        receiptHash === expectedHash;

      if (!valid) {
        invalidReceiptIds.push(receipt.receiptId);
      }

      previousHash = receipt.receiptHash;
    }

    return {
      valid: invalidReceiptIds.length === 0,
      checked: orderedReceipts.length,
      invalidReceiptIds
    };
  }

  private validate(
    input: ApprovalReceiptInput
  ): void {
    const requiredFields = [
      input.approvalId,
      input.requestId,
      input.requesterId,
      input.approverId,
      input.operation,
      input.reason,
      input.policyVersion,
      input.authorizationReference
    ];

    if (
      requiredFields.some(
        value => typeof value !== "string" || !value.trim()
      )
    ) {
      throw new Error(
        "All approval receipt fields are required."
      );
    }

    if (
      input.timestamp !== undefined &&
      !Number.isFinite(Date.parse(input.timestamp))
    ) {
      throw new Error("Invalid receipt timestamp.");
    }
  }

  private hash(data: unknown): string {
    return createHash("sha256")
      .update(this.canonicalize(data))
      .digest("hex");
  }

  private canonicalize(value: unknown): string {
    if (value === null || typeof value !== "object") {
      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value
        .map(item => this.canonicalize(item))
        .join(",")}]`;
    }

    const object = value as Record<string, unknown>;

    const sortedKeys = Object.keys(object).sort();

    return `{${sortedKeys
      .map(
        key =>
          `${JSON.stringify(key)}:${this.canonicalize(
            object[key]
          )}`
      )
      .join(",")}}`;
  }
}
