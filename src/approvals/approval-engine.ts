import { randomUUID } from "node:crypto";

export type ApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "ESCALATED"
  | "EXPIRED"
  | "CANCELLED";

export type ApprovalRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type ApprovalDecision =
  | "APPROVE"
  | "REJECT"
  | "ESCALATE";

export interface ApprovalRequest {
  id: string;
  operationId: string;
  operationType: string;
  description: string;
  requestedBy: string;
  risk: ApprovalRisk;
  status: ApprovalStatus;
  requiresHumanApproval: boolean;
  delegatedAuthorityReference?: string;
  createdAt: string;
  updatedAt: string;
  expiresAt?: string;
  decidedBy?: string;
  decision?: ApprovalDecision;
  decisionReason?: string;
}

export interface CreateApprovalInput {
  operationId: string;
  operationType: string;
  description: string;
  requestedBy: string;
  risk: ApprovalRisk;
  requiresHumanApproval: boolean;
  delegatedAuthorityReference?: string;
  expiresAt?: string;
}

export interface ApprovalSummary {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  escalated: number;
  expired: number;
  cancelled: number;
}

export class ApprovalEngine {
  private requests = new Map<string, ApprovalRequest>();

  createRequest(input: CreateApprovalInput): ApprovalRequest {
    if (
      !input.operationId.trim() ||
      !input.operationType.trim() ||
      !input.description.trim() ||
      !input.requestedBy.trim()
    ) {
      throw new Error("Required approval request fields are missing.");
    }

    if (input.expiresAt) {
      const expiration = Date.parse(input.expiresAt);

      if (
        Number.isNaN(expiration) ||
        expiration <= Date.now()
      ) {
        throw new Error("Approval expiration must be a future date.");
      }
    }

    const now = new Date().toISOString();

    const request: ApprovalRequest = {
      id: randomUUID(),
      ...input,
      status: "PENDING",
      createdAt: now,
      updatedAt: now
    };

    this.requests.set(request.id, request);

    return structuredClone(request);
  }

  decide(
    requestId: string,
    decision: ApprovalDecision,
    decidedBy: string,
    reason: string,
    authorizationVerified: boolean
  ): ApprovalRequest {
    const request = this.requireRequest(requestId);

    if (request.status !== "PENDING") {
      throw new Error("Only pending requests can receive a decision.");
    }

    if (request.expiresAt && Date.now() >= Date.parse(request.expiresAt)) {
      request.status = "EXPIRED";
      request.updatedAt = new Date().toISOString();

      throw new Error("Approval request has expired.");
    }

    if (!decidedBy.trim() || !reason.trim()) {
      throw new Error("Decision maker and reason are required.");
    }

    if (!authorizationVerified) {
      throw new Error("Decision-maker authorization was not verified.");
    }

    if (
      request.risk === "CRITICAL" &&
      decision === "APPROVE"
    ) {
      throw new Error(
        "Critical-risk operations cannot be approved by this engine."
      );
    }

    if (
      request.requiresHumanApproval &&
      decision === "APPROVE" &&
      decidedBy === request.requestedBy
    ) {
      throw new Error(
        "A requester cannot approve their own human-review request."
      );
    }

    request.decision = decision;
    request.decidedBy = decidedBy;
    request.decisionReason = reason;

    switch (decision) {
      case "APPROVE":
        request.status = "APPROVED";
        break;

      case "REJECT":
        request.status = "REJECTED";
        break;

      case "ESCALATE":
        request.status = "ESCALATED";
        break;
    }

    request.updatedAt = new Date().toISOString();

    return structuredClone(request);
  }

  cancelRequest(
    requestId: string,
    actor: string,
    reason: string
  ): ApprovalRequest {
    const request = this.requireRequest(requestId);

    if (request.status !== "PENDING") {
      throw new Error("Only pending requests can be cancelled.");
    }

    if (!actor.trim() || !reason.trim()) {
      throw new Error("Cancellation actor and reason are required.");
    }

    request.status = "CANCELLED";
    request.decisionReason = reason;
    request.decidedBy = actor;
    request.updatedAt = new Date().toISOString();

    return structuredClone(request);
  }

  expirePendingRequests(
    referenceTime: Date = new Date()
  ): ApprovalRequest[] {
    const expired: ApprovalRequest[] = [];

    for (const request of this.requests.values()) {
      if (
        request.status === "PENDING" &&
        request.expiresAt &&
        Date.parse(request.expiresAt) <= referenceTime.getTime()
      ) {
        request.status = "EXPIRED";
        request.updatedAt = referenceTime.toISOString();

        expired.push(structuredClone(request));
      }
    }

    return expired;
  }

  getRequest(requestId: string): ApprovalRequest | undefined {
    const request = this.requests.get(requestId);

    return request ? structuredClone(request) : undefined;
  }

  listRequests(): ApprovalRequest[] {
    return Array.from(this.requests.values()).map((request) =>
      structuredClone(request)
    );
  }

  listPendingRequests(): ApprovalRequest[] {
    return this.listRequests().filter(
      (request) => request.status === "PENDING"
    );
  }

  getSummary(): ApprovalSummary {
    const requests = this.listRequests();

    return {
      total: requests.length,
      pending: requests.filter((item) => item.status === "PENDING").length,
      approved: requests.filter((item) => item.status === "APPROVED").length,
      rejected: requests.filter((item) => item.status === "REJECTED").length,
      escalated: requests.filter((item) => item.status === "ESCALATED").length,
      expired: requests.filter((item) => item.status === "EXPIRED").length,
      cancelled: requests.filter((item) => item.status === "CANCELLED").length
    };
  }

  private requireRequest(requestId: string): ApprovalRequest {
    const request = this.requests.get(requestId);

    if (!request) {
      throw new Error(`Approval request not found: ${requestId}`);
    }

    return request;
  }
}
