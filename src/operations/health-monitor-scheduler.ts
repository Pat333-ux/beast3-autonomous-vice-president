import {
  ServiceHealthMonitor,
  SystemHealthReport,
} from "./service-health-monitor.js";
import { HealthAlertService } from "./health-alert-service.js";

export interface HealthMonitorSchedulerOptions {
  readonly monitor: ServiceHealthMonitor;
  readonly alertService: HealthAlertService;
  readonly intervalMs: number;
  readonly onReport?: (report: SystemHealthReport) => void;
  readonly onError?: (error: Error) => void;
}

export class HealthMonitorScheduler {
  private readonly monitor: ServiceHealthMonitor;
  private readonly alertService: HealthAlertService;
  private readonly intervalMs: number;
  private readonly onReport?: (report: SystemHealthReport) => void;
  private readonly onError?: (error: Error) => void;

  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  private executing = false;

  constructor(options: HealthMonitorSchedulerOptions) {
    if (!options.monitor || !options.alertService) {
      throw new Error(
        "A health monitor and alert service are required.",
      );
    }

    if (
      !Number.isInteger(options.intervalMs) ||
      options.intervalMs < 1_000
    ) {
      throw new Error(
        "Health monitoring interval must be at least 1000 milliseconds.",
      );
    }

    this.monitor = options.monitor;
    this.alertService = options.alertService;
    this.intervalMs = options.intervalMs;
    this.onReport = options.onReport;
    this.onError = options.onError;
  }

  start(): void {
    if (this.running) {
      return;
    }

    this.running = true;

    void this.executeCheck();

    this.timer = setInterval(() => {
      void this.executeCheck();
    }, this.intervalMs);
  }

  async stop(): Promise<void> {
    this.running = false;

    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }

    while (this.executing) {
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 25);
      });
    }
  }

  isRunning(): boolean {
    return this.running;
  }

  private async executeCheck(): Promise<void> {
    if (!this.running || this.executing) {
      return;
    }

    this.executing = true;

    try {
      const report = await this.monitor.runAll();

      if (!this.running) {
        return;
      }

      this.onReport?.(report);

      await this.alertService.evaluate(report);
    } catch (error) {
      this.reportError(error);
    } finally {
      this.executing = false;
    }
  }

  private reportError(error: unknown): void {
    const normalized =
      error instanceof Error
        ? error
        : new Error("Unknown health monitoring failure.");

    try {
      this.onError?.(normalized);
    } catch {
      // Monitoring error handlers must not crash the scheduler.
    }
  }
}
