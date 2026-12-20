```typescript
import {
  ServiceHealthCheck,
  ServiceHealthMonitor,
  HealthMonitorOptions,
  SystemHealthReport,
} from "./service-health-monitor.js";

import {
  HealthAlertProvider,
  HealthAlertService,
} from "./health-alert-service.js";

import {
  HealthMonitorScheduler,
} from "./health-monitor-scheduler.js";

export interface CreateHealthMonitorOptions {
  readonly checks: readonly ServiceHealthCheck[];
  readonly alertProvider: HealthAlertProvider;
  readonly intervalMs?: number;
  readonly minimumAlertIntervalMs?: number;
  readonly monitorOptions?: Omit<HealthMonitorOptions, "checks">;
  readonly onReport?: (report: SystemHealthReport) => void;
  readonly onError?: (error: Error) => void;
}

export interface HealthMonitorRuntime {
  readonly monitor: ServiceHealthMonitor;
  readonly alertService: HealthAlertService;
  readonly scheduler: HealthMonitorScheduler;
  start(): void;
  stop(): Promise<void>;
}

export function createHealthMonitor(
  options: CreateHealthMonitorOptions,
): HealthMonitorRuntime {
  if (!options.alertProvider) {
    throw new Error("An alert provider is required.");
  }

  if (!Array.isArray(options.checks) || options.checks.length === 0) {
    throw new Error("At least one health check is required.");
  }

  const monitor = new ServiceHealthMonitor({
    checks: [...options.checks],
    ...options.monitorOptions,
  });

  const alertService = new HealthAlertService({
    provider: options.alertProvider,
    minimumIntervalMs:
      options.minimumAlertIntervalMs ?? 60_000,
  });

  const scheduler = new HealthMonitorScheduler({
    monitor,
    alertService,
    intervalMs: options.intervalMs ?? 30_000,
    onReport: options.onReport,
    onError: options.onError,
  });

  return {
    monitor,
    alertService,
    scheduler,

    start(): void {
      scheduler.start();
    },

    async stop(): Promise<void> {
      await scheduler.stop();
    },
  };
}
```
