
import { randomUUID } from "crypto";

export type OperationalTaskStatus =
  | "QUEUED"
  | "READY"
  | "RUNNING"
  | "COMPLETED"
  | "FAILED"
  | "REQUIRES_HUMAN_REVIEW";

export type OperationalTaskRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface OperationalTask {
  id: string;
  type: string;
  status: OperationalTaskStatus;
  risk: OperationalTaskRisk;
  payload: Record<string, unknown>;
  approvalReference?: string;
  createdAt: string;
}

export interface OperationsTaskRepository {
  getNextTasks(limit: number): Promise<OperationalTask[]>;
  markRunning(taskId: string, workerId: string): Promise<boolean>;
  markCompleted(taskId: string, result: Record<string, unknown>): Promise<void>;
  markFailed(taskId: string, reason: string): Promise<void>;
  markForHumanReview(taskId: string, reason: string): Promise<void>;
}

export interface OperationsTaskHandler {
  execute(
    task: OperationalTask,
    context: { workerId: string; executionId: string }
  ): Promise<Record<string, unknown>>;
}

export interface OperationsWorkerAudit {
  record(event: {
    eventId: string;
    taskId: string;
    workerId: string;
    eventType: string;
    outcome: string;
    timestamp: string;
    details?: Record<string, unknown>;
  }): Promise<void>;
}

export interface OperationsWorkerOptions {
  workerId?: string;
  pollingIntervalMs?: number;
  batchSize?: number;
  maximumExecutionMs?: number;
  enabled?: boolean;
}

export class OperationsWorker {
  private readonly workerId: string;
  private readonly pollingIntervalMs: number;
  private readonly batchSize: number;
  private readonly maximumExecutionMs: number;
  private readonly enabled: boolean;

  private running = false;
  private processing = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly repository: OperationsTaskRepository,
    private readonly audit: OperationsWorkerAudit,
    private readonly handlers: Map<string, OperationsTaskHandler>,
    options: OperationsWorkerOptions = {}
  ) {
    this.workerId = options.workerId ?? `operations-${randomUUID()}`;
    this.pollingIntervalMs = options.pollingIntervalMs ?? 10_000;
    this.batchSize = options.batchSize ?? 10;
    this.maximumExecutionMs = options.maximumExecutionMs ?? 60_000;
    this.enabled = options.enabled ?? false;

    if (
      this.pollingIntervalMs < 1_000 ||
      this.batchSize < 1 ||
      this.batchSize > 100 ||
      this.maximumExecutionMs < 1_000
    ) {
      throw new Error("Invalid operations worker configuration.");
    }
  }

  /**
   * Starts background polling.
   * The worker remains disabled unless explicitly enabled.
   */
  start(): void {
    if (!this.enabled) {
      throw new Error("Operations worker is disabled by configuration.");
    }

    if (this.running) {
      return;
    }

    this.running = true;

    this.timer = setInterval(() => {
      void this.runOnce().catch((error: unknown) => {
        this.recordWorkerError(error);
      });
    }, this.pollingIntervalMs);

    void this.runOnce().catch((error: unknown) => {
      this.recordWorkerError(error);
    });
  }

  /**
   * Stops future polling. An active task is allowed to finish.
   */
  stop(): void {
    this.running = false;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /**
   * Processes one batch of eligible tasks.
   * Concurrent calls within this process are prevented.
   */
  async runOnce(): Promise<number> {
    if (!this.enabled || this.processing) {
      return 0;
    }

    this.processing = true;
    let processed = 0;

    try {
      const tasks = await this.repository.getNextTasks(this.batchSize);

      for (const task of tasks) {
        if (!this.running && this.timer) {
          break;
        }

        await this.processTask(task);
        processed += 1;
      }

      return processed;
    } finally {
      this.processing = false;
    }
  }

  private async processTask(task: OperationalTask): Promise<void> {
    if (task.status !== "READY") {
      return;
    }

    if (task.risk === "HIGH" || task.risk === "CRITICAL") {
      await this.repository.markForHumanReview(
        task.id,
        "High-risk and critical tasks require human review."
      );

      await this.writeAudit(task, "TASK_ESCALATED", "HUMAN_REVIEW_REQUIRED");
      return;
    }

    if (task.risk !== "LOW") {
      await this.repository.markForHumanReview(
        task.id,
        "Automatic execution is restricted to explicitly eligible low-risk tasks."
      );

      await this.writeAudit(task, "TASK_ESCALATED", "HUMAN_REVIEW_REQUIRED");
      return;
    }

    const handler = this.handlers.get(task.type);

    if (!handler) {
      await this.repository.markForHumanReview(
        task.id,
        `No registered handler exists for task type: ${task.type}`
      );

      await this.writeAudit(task, "TASK_ESCALATED", "HANDLER_NOT_REGISTERED");
      return;
    }

    // Claim the task atomically in the repository to prevent
    // multiple worker instances from executing the same task.
    const claimed = await this.repository.markRunning(task.id, this.workerId);

    if (!claimed) {
      return;
    }

    const executionId = randomUUID();
    const startedAt = new Date().toISOString();

    await this.writeAudit(task, "TASK_STARTED", "RUNNING", {
      executionId,
      startedAt
    });

    try {
      const result = await this.executeWithTimeout(
        handler,
        task,
        executionId
      );

      await this.repository.markCompleted(task.id, {
        executionId,
        completedAt: new Date().toISOString(),
        result
      });

      await this.writeAudit(task, "TASK_COMPLETED", "SUCCESS", {
        executionId
      });
    } catch (error) {
      const reason = this.safeErrorMessage(error);

      await this.repository.markFailed(task.id, reason);

      await this.writeAudit(task, "TASK_FAILED", "FAILURE", {
        executionId,
        reason
      });
    }
  }

  private async executeWithTimeout(
    handler: OperationsTaskHandler,
    task: OperationalTask,
    executionId: string
  ): Promise<Record<string, unknown>> {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

    try {
      return await Promise.race([
        handler.execute(task, {
          workerId: this.workerId,
          executionId
        }),
        new Promise<never>((_, reject) => {
          timeoutHandle = setTimeout(() => {
            reject(new Error("Task execution exceeded its time limit."));
          }, this.maximumExecutionMs);
        })
      ]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
  }

  private async writeAudit(
    task: OperationalTask,
    eventType: string,
    outcome: string,
    details?: Record<string, unknown>
  ): Promise<void> {
    await this.audit.record({
      eventId: randomUUID(),
      taskId: task.id,
      workerId: this.workerId,
      eventType,
      outcome,
      timestamp: new Date().toISOString(),
      details
    });
  }

  private safeErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message.slice(0, 500);
    }

    return "An unknown operational task error occurred.";
  }

  private recordWorkerError(error: unknown): void {
    const message = this.safeErrorMessage(error);

    // Do not write task payloads or sensitive information to console.
    console.error(`[OperationsWorker:${this.workerId}] ${message}`);
  }

  getStatus(): {
    workerId: string;
    enabled: boolean;
    running: boolean;
    processing: boolean;
    pollingIntervalMs: number;
  } {
    return {
      workerId: this.workerId,
      enabled: this.enabled,
      running: this.running,
      processing: this.processing,
      pollingIntervalMs: this.pollingIntervalMs
    };
  }
}
