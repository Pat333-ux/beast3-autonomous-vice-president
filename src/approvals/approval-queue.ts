import { ApprovalEngine, ApprovalRequest } from "./approval-engine.js";

export type ApprovalQueueFilter =
  | "ALL"
  | "PENDING"
  | "HIGH_RISK"
  | "CRITICAL_RISK"
  | "ESCALATED";

export interface ApprovalQueueItem {
  requestId: string;
  operationId: string;
  operationType: string;
  description: string;
  requestedBy: string;
  risk: string;
  status: string;
  createdAt: string;
  expiresAt?: string;
  requiresHumanApproval: boolean;
}

export interface ApprovalQueueSummary {
  totalItems: number;
  pendingItems: number;
  highRiskItems: number;
  criticalRiskItems: number;
  escalatedItems: number;
}

export class ApprovalQueue {
  constructor(private readonly approvalEngine: ApprovalEngine) {}

  getQueue(
    filter: ApprovalQueueFilter = "ALL"
  ): ApprovalQueueItem[] {
    const requests = this.approvalEngine.listRequests();

    return requests
      .filter((request) => this.matchesFilter(request, filter))
      .map((request) => this.toQueueItem(request))
      .sort((a, b) => {
        const priorityDifference =
          this.riskWeight(b.risk) - this.riskWeight(a.risk);

        if (priorityDifference !== 0) {
          return priorityDifference;
        }

        return a.createdAt.localeCompare(b.createdAt);
      });
  }

  getPendingQueue(): ApprovalQueueItem[] {
    return this.getQueue("PENDING");
  }

  getEscalatedQueue(): ApprovalQueueItem[] {
    return this.getQueue("ESCALATED");
  }

  getSummary(): ApprovalQueueSummary {
    const all = this.approvalEngine.listRequests();

    return {
      totalItems: all.length,
      pendingItems: all.filter(
        (item) => item.status === "PENDING"
      ).length,
      highRiskItems: all.filter(
        (item) => item.risk === "HIGH" && item.status === "PENDING"
      ).length,
      criticalRiskItems: all.filter(
        (item) => item.risk === "CRITICAL" && item.status === "PENDING"
      ).length,
      escalatedItems: all.filter(
        (item) => item.status === "ESCALATED"
      ).length
    };
  }

  getRequestDetails(requestId: string): ApprovalRequest | undefined {
    return this.approvalEngine.getRequest(requestId);
  }

  private matchesFilter(
    request: ApprovalRequest,
    filter: ApprovalQueueFilter
  ): boolean {
    switch (filter) {
      case "PENDING":
        return request.status === "PENDING";

      case "HIGH_RISK":
        return (
          request.status === "PENDING" &&
          request.risk === "HIGH"
        );

      case "CRITICAL_RISK":
        return (
          request.status === "PENDING" &&
          request.risk === "CRITICAL"
        );

      case "ESCALATED":
        return request.status === "ESCALATED";

      case "ALL":
      default:
        return true;
    }
  }

  private riskWeight(risk: string): number {
    const weights: Record<string, number> = {
      CRITICAL: 4,
      HIGH: 3,
      MEDIUM: 2,
      LOW: 1
    };

    return weights[risk] ?? 0;
  }

  private toQueueItem(
    request: ApprovalRequest
  ): ApprovalQueueItem {
    return {
      requestId: request.id,
      operationId: request.operationId,
      operationType: request.operationType,
      description: request.description,
      requestedBy: request.requestedBy,
      risk: request.risk,
      status: request.status,
      createdAt: request.createdAt,
      expiresAt: request.expiresAt,
      requiresHumanApproval: request.requiresHumanApproval
    };
  }
}
