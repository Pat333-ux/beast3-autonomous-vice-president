import {
  ServiceHealthStatus,
  SystemHealthReport,
} from "./service-health-monitor.js";

export type HealthAlertSeverity = "warning" | "critical";

export interface HealthAlert {
  readonly alertId: string;
  readonly severity: HealthAlertSeverity;
  readonly status: ServiceHealthStatus;
  readonly title: string;
  readonly message: string;
  readonly failedChecks: readonly string[];
  readonly generatedAt: string;
}

export interface HealthAlertDeliveryResult {
  readonly delivered: boolean;
  readonly providerReference?: string;
  readonly error?: string;
}

export interface HealthAlertProvider {
  send(alert: HealthAlert): Promise<HealthAlertDeliveryResult>;
}

export interface HealthAlertServiceOptions {
  readonly provider: HealthAlertProvider;
  readonly minimumIntervalMs?: number;
  readonly clock?: () => Date;
  readonly createAlertId?: () => string;
}

export class HealthAlertService {
  private readonly provider: HealthAlertProvider;
  private readonly minimumIntervalMs: number;
  private readonly clock: () => Date;
  private readonly createAlertId: () => string;
  private readonly lastDeliveryByStatus = new Map<
    ServiceHealthStatus,
    number
  >();

  constructor(options: HealthAlertServiceOptions) {
    if (!options.provider) {
      throw new Error("A health alert provider is required.");
    }

    const interval = options.minimumIntervalMs ?? 60_000;

    if (!Number.isInteger(interval) || interval < 0) {
      throw new Error(
        "minimumIntervalMs must be a non-negative integer.",
      );
    }

    this.provider = options.provider;
    this.minimumIntervalMs = interval;
    this.clock = options.clock ?? (() => new Date());
    this.createAlertId =
      options.createAlertId ?? (() => crypto.randomUUID());
  }

  async evaluate(
    report: SystemHealthReport,
  ): Promise<HealthAlertDeliveryResult | null> {
    if (
      report.status !== "degraded" &&
      report.status !== "unavailable"
    ) {
      return null;
    }

    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      throw new Error("The health alert clock returned an invalid date.");
    }

    const previousDelivery = this.lastDeliveryByStatus.get(
      report.status,
    );

    if (
      previousDelivery !== undefined &&
      now.getTime() - previousDelivery < this.minimumIntervalMs
    ) {
      return null;
    }

    const failedChecks = report.checks
      .filter((check) => check.status !== "healthy")
      .map((check) => check.name);

    const severity: HealthAlertSeverity =
      report.status === "unavailable" ? "critical" : "warning";

    const alert: HealthAlert = {
      alertId: this.createAlertId(),
      severity,
      status: report.status,
      title:
        report.status === "unavailable"
          ? "Critical service availability failure"
          : "Service health degraded",
      message:
        `${failedChecks.length} health check(s) require attention.`,
      failedChecks,
      generatedAt: now.toISOString(),
    };

    const result = await this.provider.send(alert);

    if (result.delivered) {
      this.lastDeliveryByStatus.set(
        report.status,
        now.getTime(),
      );
    }

    return result;
  }

  resetDeliveryCooldown(status?: ServiceHealthStatus): void {
    if (status) {
      this.lastDeliveryByStatus.delete(status);
      return;
    }

    this.lastDeliveryByStatus.clear();
  }
}
