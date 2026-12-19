
import { randomUUID } from "crypto";

export type RecoveryStatus =
  | "PENDING"
  | "ELIGIBLE"
  | "IN_PROGRESS"
  | "RECOVERED"
  | "FAILED"
  | "REQUIRES_HUMAN_REVIEW"
  | "BLOCKED";

export type RecoveryRisk = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface RecoveryCandidate {
  id: string;
  resourceType: string;
  resourceId: string;
  failureReason: string;
  risk: RecoveryRisk;
  status: RecoveryStatus;
  retryCount: number;
  maximumRetries: number;
  createdAt: string;
  lastAttemptAt?: string;
}

export interface RecoveryResult {
  success: boolean;
  message: string;
  evidenceReference?: string;
}

export interface RecoveryRepository {
  getPendingCandidates(limit: number): Promise<RecoveryCandidate[]>;
  claimCandidate(candidateId: string, workerId: string): Promise<boolean>;
  markRecovered(candidateId: string, result: RecoveryResult): Promise<void>;
  markFailed(candidateId: string, reason: string): Promise<void>;
  markForHumanReview(candidateId: string, reason: string): Promise<void>;
  markBlocked(candidateId: string, reason: string): Promise<void>;
}

export interface RecoveryHandler {
  recover(
    candidate: RecoveryCandidate,
    context: {
      workerId: string;
      recoveryId: string;
    }
  ): Promise<RecoveryResult>;
}

export interface RecoveryAudit {
  record(event: {
    eventId: string;
    candidateId: string;
    recoveryId: string;
    eventType: string;
    outcome: string;
    timestamp: string;
    details?: Record<string, unknown>;
  }): Promise<void>;
}

export interface RecoveryWorkerOptions {
  enabled?: boolean;
  workerId?: string;
  pollingIntervalMs?: number;
  batchSize?: number;
  maximumExecutionMs?: number;
}

export class RecoveryWorker {
  private readonly enabled: boolean;
  private readonly workerId: string;
  private readonly pollingIntervalMs: number;
  private readonly batchSize: number;
  private readonly maximumExecutionMs: number;

  private running = false;
  private processing = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly repository: RecoveryRepository,
    private readonly audit: RecoveryAudit,
    private readonly handlers: Map<string, RecoveryHandler>,
    options: RecoveryWorkerOptions = {}
  ) {
    this.enabled = options.enabled ?? false;
    this.workerId = options.workerId ?? `recovery-${randomUUID()}`;
    this.pollingIntervalMs = options.pollingIntervalMs ?? 60_000;
    this.batchSize = options.batchSize ?? 10;
    this.maximumExecutionMs = options.maximumExecutionMs ?? 60_000;

    if (
      this.pollingIntervalMs < 1_000 ||
      this.batchSize < 1 ||
      this.batchSize > 100 ||
      this.maximumExecutionMs < 1_000
    ) {
      throw new Error("Invalid recovery worker configuration.");
    }
  }

  start(): void {
    if (!this.enabled) {
      throw new Error("Recovery worker is disabled.");
    }

    if (this.running) {
      return;
    }

    this.running = true;

    this.timer = setInterval(() => {
      void this.runOnce().catch((error: unknown) => {
        this.logError(error);
      });
    }, this.pollingIntervalMs);

    void this.runOnce().catch((error: unknown) => {
      this.logError(error);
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
      const candidates = await this.repository.getPendingCandidates(
        this.batchSize
      );

      for (const candidate of candidates) {
        if (!this.running && this.timer) {
          break;
        }

        await this.processCandidate(candidate);
        reviewed += 1;
      }

      return reviewed;
    } finally {
      this.processing = false;
    }
  }

  private async processCandidate(
    candidate: RecoveryCandidate
  ): Promise<void> {
    if (candidate.status !== "PENDING" && candidate.status !== "ELIGIBLE") {
      return;
    }

    if (
      !Number.isInteger(candidate.retryCount) ||
      !Number.isInteger(candidate.maximumRetries) ||
      candidate.retryCount < 0 ||
      candidate.maximumRetries < 0
    ) {
      await this.repository.markForHumanReview(
        candidate.id,
        "Recovery retry metadata is invalid."
      );
      return;
    }

    if (candidate.risk !== "LOW") {
      await this.repository.markForHumanReview(
        candidate.id,
        "Only low-risk recovery operations are eligible for automatic processing."
      );

      await this.writeAudit(
        candidate,
        "RECOVERY_ESCALATED",
        "HUMAN_REVIEW_REQUIRED"
      );

      return;
    }

    if (candidate.retryCount >= candidate.maximumRetries) {
      await this.repository.markBlocked(
        candidate.id,
        "Maximum recovery attempts have been reached."
      );

      await this.writeAudit(
        candidate,
        "RECOVERY_RETRY_LIMIT_REACHED",
        "BLOCKED"
      );

      return;
    }

    const handler = this.handlers.get(candidate.resourceType);

    if (!handler) {
      await this.repository.markForHumanReview(
        candidate.id,
        `No recovery handler registered for ${candidate.resourceType}.`
      );

      await this.writeAudit(
        candidate,
        "RECOVERY_HANDLER_MISSING",
        "HUMAN_REVIEW_REQUIRED"
      );

      return;
    }

    const claimed = await this.repository.claimCandidate(
      candidate.id,
      this.workerId
    );

    if (!claimed) {
      return;
    }

    const recoveryId = randomUUID();

    await this.writeAudit(
      candidate,
      "RECOVERY_STARTED",
      "IN_PROGRESS",
      recoveryId
    );

    try {
      const result = await this.withTimeout(
        handler.recover(candidate, {
          workerId: this.workerId,
          recoveryId
        }),
        this.maximumExecutionMs
      );

      if (!result.success) {
        await this.repository.markFailed(
          candidate.id,
          result.message.slice(0, 500)
        );

        await this.writeAudit(
          candidate,
          "RECOVERY_FAILED",
          "FAILURE",
          recoveryId
        );

        return;
      }

      await this.repository.markRecovered(candidate.id, result);

      await this.writeAudit(
        candidate,
        "RECOVERY_COMPLETED",
        "RECOVERED",
        recoveryId
      );
    } catch (error) {
      const reason = this.safeMessage(error);

      await this.repository.markFailed(candidate.id, reason);

      await this.writeAudit(
        candidate,
        "RECOVERY_FAILED",
        "FAILURE",
        recoveryId
      );
    }
  }

  private async writeAudit(
    candidate: RecoveryCandidate,
    eventType: string,
    outcome: string,
    recoveryId = randomUUID()
  ): Promise<void> {
    await this.audit.record({
      eventId: randomUUID(),
      candidateId: candidate.id,
      recoveryId,
      eventType,
      outcome,
      timestamp: new Date().toISOString(),
      details: {
        resourceType: candidate.resourceType,
        risk: candidate.risk,
        retryCount: candidate.retryCount
      }
    });
  }

  private async withTimeout<T>(
    operation: Promise<T>,
    timeoutMs: number
  ): Promise<T> {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        operation,
        new Promise<T>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error("Recovery operation timed out."));
          }, timeoutMs);
        })
      ]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private safeMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message.slice(0, 500);
    }

    return "Unknown recovery error.";
  }

  private logError(error: unknown): void {
    console.error(`[RecoveryWorker:${this.workerId}] ${this.safeMessage(error)}`);
  }

  getStatus(): {
    enabled: boolean;
    running: boolean;
    processing: boolean;
    workerId: string;
    pollingIntervalMs: number;
  } {
    return {
      enabled: this.enabled,
      running: this.running,
      processing: this.processing,
      workerId: this.workerId,
      pollingIntervalMs: this.pollingIntervalMs
    };
  }
}
