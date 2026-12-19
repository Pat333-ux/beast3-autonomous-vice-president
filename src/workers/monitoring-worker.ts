
import { randomUUID } from "crypto";

export type MonitorStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "UNAVAILABLE"
  | "UNKNOWN";

export type MonitorSeverity = "INFO" | "WARNING" | "HIGH" | "CRITICAL";

export interface MonitoredComponent {
  id: string;
  name: string;
  category: string;
  enabled: boolean;
  endpoint?: string;
  critical: boolean;
}

export interface ComponentHealthResult {
  componentId: string;
  status: MonitorStatus;
  checkedAt: string;
  responseTimeMs?: number;
  message?: string;
}

export interface MonitoringAlert {
  id: string;
  componentId: string;
  severity: MonitorSeverity;
  status: MonitorStatus;
  message: string;
  createdAt: string;
}

export interface MonitoringRepository {
  getEnabledComponents(): Promise<MonitoredComponent[]>;
  saveHealthResult(result: ComponentHealthResult): Promise<void>;
  createAlert(alert: MonitoringAlert): Promise<void>;
}

export interface ComponentHealthChecker {
  check(component: MonitoredComponent): Promise<ComponentHealthResult>;
}

export interface MonitoringAudit {
  record(event: {
    eventId: string;
    componentId: string;
    eventType: string;
    timestamp: string;
    details: Record<string, unknown>;
  }): Promise<void>;
}

export interface MonitoringWorkerOptions {
  enabled?: boolean;
  pollingIntervalMs?: number;
  batchSize?: number;
  timeoutMs?: number;
}

export class MonitoringWorker {
  private readonly enabled: boolean;
  private readonly pollingIntervalMs: number;
  private readonly batchSize: number;
  private readonly timeoutMs: number;

  private running = false;
  private processing = false;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    private readonly repository: MonitoringRepository,
    private readonly checker: ComponentHealthChecker,
    private readonly audit: MonitoringAudit,
    options: MonitoringWorkerOptions = {}
  ) {
    this.enabled = options.enabled ?? false;
    this.pollingIntervalMs = options.pollingIntervalMs ?? 60_000;
    this.batchSize = options.batchSize ?? 50;
    this.timeoutMs = options.timeoutMs ?? 10_000;

    if (
      this.pollingIntervalMs < 1_000 ||
      this.batchSize < 1 ||
      this.batchSize > 500 ||
      this.timeoutMs < 500
    ) {
      throw new Error("Invalid monitoring worker configuration.");
    }
  }

  start(): void {
    if (!this.enabled) {
      throw new Error("Monitoring worker is disabled.");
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
    let checked = 0;

    try {
      const components = await this.repository.getEnabledComponents();

      for (const component of components.slice(0, this.batchSize)) {
        if (!this.running && this.timer) {
          break;
        }

        await this.monitorComponent(component);
        checked += 1;
      }

      return checked;
    } finally {
      this.processing = false;
    }
  }

  private async monitorComponent(
    component: MonitoredComponent
  ): Promise<void> {
    if (!component.enabled) {
      return;
    }

    let result: ComponentHealthResult;

    try {
      result = await this.withTimeout(
        this.checker.check(component),
        this.timeoutMs
      );

      if (result.componentId !== component.id) {
        throw new Error("Health checker returned an unexpected component ID.");
      }

      if (
        !["HEALTHY", "DEGRADED", "UNAVAILABLE", "UNKNOWN"].includes(
          result.status
        )
      ) {
        throw new Error("Health checker returned an invalid status.");
      }
    } catch (error) {
      result = {
        componentId: component.id,
        status: "UNKNOWN",
        checkedAt: new Date().toISOString(),
        message: this.safeMessage(error)
      };
    }

    await this.repository.saveHealthResult(result);

    const severity = this.determineSeverity(
      component.critical,
      result.status
    );

    if (severity) {
      const alert: MonitoringAlert = {
        id: randomUUID(),
        componentId: component.id,
        severity,
        status: result.status,
        message: result.message ?? `${component.name} health status: ${result.status}`,
        createdAt: new Date().toISOString()
      };

      await this.repository.createAlert(alert);

      await this.audit.record({
        eventId: randomUUID(),
        componentId: component.id,
        eventType: "COMPONENT_HEALTH_ALERT",
        timestamp: new Date().toISOString(),
        details: {
          severity,
          status: result.status,
          criticalComponent: component.critical
        }
      });
    }
  }

  private determineSeverity(
    critical: boolean,
    status: MonitorStatus
  ): MonitorSeverity | undefined {
    if (status === "HEALTHY") {
      return undefined;
    }

    if (status === "UNAVAILABLE" && critical) {
      return "CRITICAL";
    }

    if (status === "UNAVAILABLE") {
      return "HIGH";
    }

    if (status === "UNKNOWN" && critical) {
      return "HIGH";
    }

    if (status === "DEGRADED" && critical) {
      return "WARNING";
    }

    if (status === "UNKNOWN" || status === "DEGRADED") {
      return "WARNING";
    }

    return "INFO";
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
            reject(new Error("Component health check timed out."));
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
      return error.message.slice(0, 300);
    }

    return "Unknown component monitoring error.";
  }

  private logError(error: unknown): void {
    console.error(`[MonitoringWorker] ${this.safeMessage(error)}`);
  }

  getStatus(): {
    enabled: boolean;
    running: boolean;
    processing: boolean;
    pollingIntervalMs: number;
    timeoutMs: number;
  } {
    return {
      enabled: this.enabled,
      running: this.running,
      processing: this.processing,
      pollingIntervalMs: this.pollingIntervalMs,
      timeoutMs: this.timeoutMs
    };
  }
}
