
import { randomUUID } from "crypto";

export type ApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "EXPIRED"
  | "ESCALATED"
  | "REQUIRES_HUMAN_REVIEW";

export type ApprovalRisk = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface ApprovalRequest {
  id: string;
  requesterId: string;
  actionType: string;
  risk: ApprovalRisk;
  status: ApprovalStatus;
  createdAt: string;
  expiresAt: string;
  approvalReference?: string;
}

export interface ApprovalWorkerRepository {
  getPendingApprovals(limit: number): Promise<ApprovalRequest[]>;
  markExpired(approvalId: string, reason: string): Promise<boolean>;
  markEscalated(approvalId: string, reason: string): Promise<boolean>;
  markForHumanReview(approvalId: string, reason: string): Promise<boolean>;
}

export interface ApprovalWorkerAudit {
  record(event: {
    eventId: string;
    approvalId: string;
    eventType: string;
    outcome: string;
    timestamp: string;
    details?: Record<string, unknown>;
  }): Promise<void>;
}

export interface ApprovalWorkerOptions {
  enabled?: boolean;
  pollingIntervalMs?: number;
  batchSize?: number;
  escalationAfterMs?: number;
}

export class ApprovalWorker {
  private readonly enabled: boolean;
  private readonly pollingIntervalMs: number;
  private readonly batchSize: number;
  private readonly escalationAfterMs: number;

  private running = false;
  private processing = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly repository: ApprovalWorkerRepository,
    private readonly audit: ApprovalWorkerAudit,
    options: ApprovalWorkerOptions = {}
  ) {
    this.enabled = options.enabled ?? false;
    this.pollingIntervalMs = options.pollingIntervalMs ?? 30_000;
    this.batchSize = options.batchSize ?? 25;
    this.escalationAfterMs = options.escalationAfterMs ?? 24 * 60 * 60 * 1000;

    if (
      this.pollingIntervalMs < 1_000 ||
      this.batchSize < 1 ||
      this.batchSize > 250 ||
      this.escalationAfterMs < 0
    ) {
      throw new Error("Invalid approval worker configuration.");
    }
  }

  start(): void {
    if (!this.enabled) {
      throw new Error("Approval worker is disabled.");
    }

    if (this.running) {
      return;
    }

    this.running = true;

    this.timer = setInterval(() => {
      void this.runOnce().catch((error: unknown) => {
        this.logWorkerError(error);
      });
    }, this.pollingIntervalMs);

    void this.runOnce().catch((error: unknown) => {
      this.logWorkerError(error);
    });
  }

  stop(): void {
    this.running = false;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  async runOnce(): Promise<number> {
    if (!this.enabled || this.processing) {
      return 0;
    }

    this.processing = true;
    let reviewed = 0;

    try {
      const requests = await this.repository.getPendingApprovals(
        this.batchSize
      );

      for (const request of requests) {
        if (!this.running && this.timer) {
          break;
        }

        await this.reviewRequest(request);
        reviewed += 1;
      }

      return reviewed;
    } finally {
      this.processing = false;
    }
  }

  private async reviewRequest(request: ApprovalRequest): Promise<void> {
    if (request.status !== "PENDING") {
      return;
    }

    const now = Date.now();
    const expiration = Date.parse(request.expiresAt);
    const creation = Date.parse(request.createdAt);

    if (
      !Number.isFinite(expiration) ||
      !Number.isFinite(creation) ||
      expiration <= creation
    ) {
      const changed = await this.repository.markForHumanReview(
        request.id,
        "Approval request contains invalid lifecycle timestamps."
      );

      if (changed) {
        await this.writeAudit(
          request,
          "APPROVAL_DATA_EXCEPTION",
          "HUMAN_REVIEW_REQUIRED"
        );
      }

      return;
    }

    if (expiration <= now) {
      const changed = await this.repository.markExpired(
        request.id,
        "Approval request passed its expiration timestamp."
      );

      if (changed) {
        await this.writeAudit(
          request,
          "APPROVAL_EXPIRED",
          "EXPIRED"
        );
      }

      return;
    }

    if (request.risk === "CRITICAL") {
      const changed = await this.repository.markForHumanReview(
        request.id,
        "Critical-risk requests cannot be processed automatically."
      );

      if (changed) {
        await this.writeAudit(
          request,
          "CRITICAL_APPROVAL_ESCALATED",
          "HUMAN_REVIEW_REQUIRED"
        );
      }

      return;
    }

    const ageMs = now - creation;

    if (ageMs >= this.escalationAfterMs) {
      const changed = await this.repository.markEscalated(
        request.id,
        "Approval request exceeded the configured review interval."
      );

      if (changed) {
        await this.writeAudit(
          request,
          "APPROVAL_OVERDUE",
          "ESCALATED"
        );
      }
    }
  }

  private async writeAudit(
    request: ApprovalRequest,
    eventType: string,
    outcome: string
  ): Promise<void> {
    await this.audit.record({
      eventId: randomUUID(),
      approvalId: request.id,
      eventType,
      outcome,
      timestamp: new Date().toISOString(),
      details: {
        risk: request.risk,
        actionType: request.actionType
      }
    });
  }

  private logWorkerError(error: unknown): void {
    const message =
      error instanceof Error
        ? error.message.slice(0, 500)
        : "Unknown approval worker error.";

    console.error(`[ApprovalWorker] ${message}`);
  }

  getStatus(): {
    enabled: boolean;
    running: boolean;
    processing: boolean;
    pollingIntervalMs: number;
    batchSize: number;
  } {
    return {
      enabled: this.enabled,
      running: this.running,
      processing: this.processing,
      pollingIntervalMs: this.pollingIntervalMs,
      batchSize: this.batchSize
    };
  }
}
