
import { Pool } from "pg";

export type HealthStatus = "healthy" | "degraded" | "unhealthy";

export interface HealthCheckResult {
  component: string;
  status: HealthStatus;
  checkedAt: string;
  responseTimeMs: number;
  message: string;
}

export interface ApplicationHealthReport {
  application: string;
  status: HealthStatus;
  checkedAt: string;
  uptimeSeconds: number;
  checks: HealthCheckResult[];
}

export interface ApplicationHealthOptions {
  database: Pool;
  applicationName?: string;
}

export class ApplicationHealth {
  private readonly database: Pool;
  private readonly applicationName: string;
  private readonly startedAt: number;

  constructor(options: ApplicationHealthOptions) {
    this.database = options.database;
    this.applicationName =
      options.applicationName ?? "BEAST 3.0 Autonomous Vice President";
    this.startedAt = Date.now();
  }

  async check(): Promise<ApplicationHealthReport> {
    const checkedAt = new Date().toISOString();

    const checks = await Promise.all([
      this.checkApplication(),
      this.checkDatabase(),
    ]);

    const status = this.calculateOverallStatus(checks);

    return {
      application: this.applicationName,
      status,
      checkedAt,
      uptimeSeconds: Math.floor(
        (Date.now() - this.startedAt) / 1000
      ),
      checks,
    };
  }

  private checkApplication(): HealthCheckResult {
    return {
      component: "application",
      status: "healthy",
      checkedAt: new Date().toISOString(),
      responseTimeMs: 0,
      message: "Application health check executed.",
    };
  }

  private async checkDatabase(): Promise<HealthCheckResult> {
    const started = Date.now();
    const checkedAt = new Date().toISOString();

    try {
      await this.database.query("SELECT 1");

      return {
        component: "postgresql",
        status: "healthy",
        checkedAt,
        responseTimeMs: Date.now() - started,
        message: "Database connection is responding.",
      };
    } catch {
      return {
        component: "postgresql",
        status: "unhealthy",
        checkedAt,
        responseTimeMs: Date.now() - started,
        message: "Database health check failed.",
      };
    }
  }

  private calculateOverallStatus(
    checks: HealthCheckResult[]
  ): HealthStatus {
    if (checks.some((check) => check.status === "unhealthy")) {
      return "unhealthy";
    }

    if (checks.some((check) => check.status === "degraded")) {
      return "degraded";
    }

    return "healthy";
  }
}
