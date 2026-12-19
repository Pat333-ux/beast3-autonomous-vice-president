```typescript
export type ServiceHealthStatus =
  | "healthy"
  | "degraded"
  | "unavailable";

export interface ServiceHealthResult {
  service: string;
  status: ServiceHealthStatus;
  checkedAt: string;
  durationMs: number;
  message?: string;
}

export interface ServiceHealthCheck {
  name: string;
  check(): Promise<void>;
}

export interface HealthMonitorOptions {
  checks: ServiceHealthCheck[];
  timeoutMs?: number;
}

export interface SystemHealthReport {
  status: ServiceHealthStatus;
  checkedAt: string;
  services: ServiceHealthResult[];
  totalChecks: number;
  healthy: number;
  degraded: number;
  unavailable: number;
}

const DEFAULT_TIMEOUT_MS = 5_000;

async function runWithTimeout(
  check: ServiceHealthCheck,
  timeoutMs: number,
): Promise<ServiceHealthResult> {
  const startedAt = Date.now();

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    await Promise.race([
      check.check(),
      new Promise<never>((_, reject) => {
        timeoutHandle = setTimeout(() => {
          reject(new Error("Health check timed out."));
        }, timeoutMs);
      }),
    ]);

    return {
      service: check.name,
      status: "healthy",
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Health check failed.";

    return {
      service: check.name,
      status: "unavailable",
      checkedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      message: message.slice(0, 200),
    };
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

export class ServiceHealthMonitor {
  private readonly checks: ServiceHealthCheck[];
  private readonly timeoutMs: number;

  constructor(options: HealthMonitorOptions) {
    if (options.checks.length === 0) {
      throw new Error(
        "At least one service health check is required.",
      );
    }

    const names = options.checks.map((check) => check.name);

    if (
      names.some((name) => !name.trim()) ||
      new Set(names).size !== names.length
    ) {
      throw new Error(
        "Health check names must be non-empty and unique.",
      );
    }

    this.checks = [...options.checks];
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    if (
      !Number.isInteger(this.timeoutMs) ||
      this.timeoutMs < 100 ||
      this.timeoutMs > 60_000
    ) {
      throw new Error(
        "Health check timeout must be between 100 and 60000 milliseconds.",
      );
    }
  }

  async inspect(): Promise<SystemHealthReport> {
    const results = await Promise.all(
      this.checks.map((check) =>
        runWithTimeout(check, this.timeoutMs),
      ),
    );

    const healthy = results.filter(
      (result) => result.status === "healthy",
    ).length;

    const degraded = results.filter(
      (result) => result.status === "degraded",
    ).length;

    const unavailable = results.filter(
      (result) => result.status === "unavailable",
    ).length;

    const status: ServiceHealthStatus =
      unavailable > 0
        ? "unavailable"
        : degraded > 0
          ? "degraded"
          : "healthy";

    return {
      status,
      checkedAt: new Date().toISOString(),
      services: results,
      totalChecks: results.length,
      healthy,
      degraded,
      unavailable,
    };
  }
}
```
