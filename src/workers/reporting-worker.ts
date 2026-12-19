
import { randomUUID } from "crypto";

export type ReportType =
  | "DAILY_EXECUTIVE"
  | "WEEKLY_PERFORMANCE"
  | "GOVERNANCE"
  | "OPERATIONAL_EXCEPTION";

export type ReportStatus =
  | "GENERATED"
  | "FAILED"
  | "REQUIRES_REVIEW";

export interface ReportRequest {
  id: string;
  type: ReportType;
  requestedAt: string;
  periodStart: string;
  periodEnd: string;
}

export interface GeneratedReport {
  id: string;
  requestId: string;
  type: ReportType;
  status: ReportStatus;
  generatedAt: string;
  content: Record<string, unknown>;
  fingerprint: string;
}

export interface ReportingRepository {
  getPendingReports(limit: number): Promise<ReportRequest[]>;
  saveReport(report: GeneratedReport): Promise<void>;
  markRequestCompleted(requestId: string): Promise<void>;
  markRequestFailed(requestId: string, reason: string): Promise<void>;
}

export interface ReportGenerator {
  generate(request: ReportRequest): Promise<{
    content: Record<string, unknown>;
    sourceDataVerified: boolean;
    requiresHumanReview: boolean;
  }>;
}

export interface ReportingAudit {
  record(event: {
    eventId: string;
    reportId: string;
    eventType: string;
    outcome: string;
    timestamp: string;
    details?: Record<string, unknown>;
  }): Promise<void>;
}

export interface ReportingWorkerOptions {
  enabled?: boolean;
  pollingIntervalMs?: number;
  batchSize?: number;
  maximumGenerationMs?: number;
}

export class ReportingWorker {
  private readonly enabled: boolean;
  private readonly pollingIntervalMs: number;
  private readonly batchSize: number;
  private readonly maximumGenerationMs: number;

  private running = false;
  private processing = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly repository: ReportingRepository,
    private readonly generator: ReportGenerator,
    private readonly audit: ReportingAudit,
    options: ReportingWorkerOptions = {}
  ) {
    this.enabled = options.enabled ?? false;
    this.pollingIntervalMs = options.pollingIntervalMs ?? 60_000;
    this.batchSize = options.batchSize ?? 10;
    this.maximumGenerationMs = options.maximumGenerationMs ?? 120_000;

    if (
      this.pollingIntervalMs < 1_000 ||
      this.batchSize < 1 ||
      this.batchSize > 100 ||
      this.maximumGenerationMs < 1_000
    ) {
      throw new Error("Invalid reporting worker configuration.");
    }
  }

  start(): void {
    if (!this.enabled) {
      throw new Error("Reporting worker is disabled.");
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
    let processed = 0;

    try {
      const requests = await this.repository.getPendingReports(
        this.batchSize
      );

      for (const request of requests) {
        if (!this.running && this.timer) {
          break;
        }

        await this.processRequest(request);
        processed += 1;
      }

      return processed;
    } finally {
      this.processing = false;
    }
  }

  private async processRequest(request: ReportRequest): Promise<void> {
    const start = Date.parse(request.periodStart);
    const end = Date.parse(request.periodEnd);
    const requested = Date.parse(request.requestedAt);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      !Number.isFinite(requested) ||
      start > end ||
      end > Date.now()
    ) {
      await this.repository.markRequestFailed(
        request.id,
        "Invalid report period or request timestamp."
      );
      return;
    }

    const reportId = randomUUID();

    try {
      const generated = await this.withTimeout(
        this.generator.generate(request),
        this.maximumGenerationMs
      );

      const status: ReportStatus = generated.requiresHumanReview
        ? "REQUIRES_REVIEW"
        : generated.sourceDataVerified
          ? "GENERATED"
          : "REQUIRES_REVIEW";

      const content = generated.content;

      const fingerprint = await this.createFingerprint({
        reportId,
        requestId: request.id,
        type: request.type,
        generatedAt: new Date().toISOString(),
        content
      });

      const report: GeneratedReport = {
        id: reportId,
        requestId: request.id,
        type: request.type,
        status,
        generatedAt: new Date().toISOString(),
        content,
        fingerprint
      };

      await this.repository.saveReport(report);
      await this.repository.markRequestCompleted(request.id);

      await this.audit.record({
        eventId: randomUUID(),
        reportId,
        eventType: "REPORT_GENERATED",
        outcome: status,
        timestamp: new Date().toISOString(),
        details: {
          reportType: request.type,
          sourceDataVerified: generated.sourceDataVerified,
          requiresHumanReview: generated.requiresHumanReview,
          fingerprint
        }
      });
    } catch (error) {
      const reason = this.safeMessage(error);

      await this.repository.markRequestFailed(request.id, reason);

      await this.audit.record({
        eventId: randomUUID(),
        reportId,
        eventType: "REPORT_GENERATION_FAILED",
        outcome: "FAILURE",
        timestamp: new Date().toISOString(),
        details: { reason }
      });
    }
  }

  private async createFingerprint(
    value: Record<string, unknown>
  ): Promise<string> {
    const { createHash } = await import("crypto");

    const canonical = this.canonicalize(value);

    return createHash("sha256")
      .update(canonical)
      .digest("hex");
  }

  private canonicalize(value: unknown): string {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value.map((item) => this.canonicalize(item)).join(",")}]`;
    }

    if (typeof value === "object") {
      const record = value as Record<string, unknown>;

      const entries = Object.keys(record)
        .sort()
        .map(
          (key) =>
            `${JSON.stringify(key)}:${this.canonicalize(record[key])}`
        );

      return `{${entries.join(",")}}`;
    }

    throw new Error("Unsupported value in report fingerprint.");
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
            reject(new Error("Report generation timed out."));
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

    return "Unknown report generation error.";
  }

  private logError(error: unknown): void {
    console.error(`[ReportingWorker] ${this.safeMessage(error)}`);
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
