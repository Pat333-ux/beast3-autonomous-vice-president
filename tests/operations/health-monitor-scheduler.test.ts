```typescript
import { afterEach, describe, expect, it, vi } from "vitest";
import { HealthMonitorScheduler } from "../../src/operations/health-monitor-scheduler.js";
import type { SystemHealthReport } from "../../src/operations/service-health-monitor.js";

function createReport(): SystemHealthReport {
  return {
    generatedAt: new Date().toISOString(),
    overallStatus: "healthy",
    services: [],
    summary: {
      total: 0,
      healthy: 0,
      degraded: 0,
      unhealthy: 0,
      unknown: 0
    }
  } as SystemHealthReport;
}

describe("HealthMonitorScheduler", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("starts and runs the health monitor on schedule", async () => {
    vi.useFakeTimers();

    const report = createReport();
    const runAll = vi.fn().mockResolvedValue(report);
    const onReport = vi.fn();

    const scheduler = new HealthMonitorScheduler({
      monitor: { runAll } as never,
      intervalMs: 1_000,
      onReport
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(runAll).toHaveBeenCalledTimes(1);
    expect(onReport).toHaveBeenCalledWith(report);

    scheduler.stop();
  });

  it("does not start multiple scheduling loops", () => {
    vi.useFakeTimers();

    const runAll = vi.fn().mockResolvedValue(createReport());

    const scheduler = new HealthMonitorScheduler({
      monitor: { runAll } as never,
      intervalMs: 1_000
    });

    scheduler.start();
    scheduler.start();

    expect(vi.getTimerCount()).toBe(1);

    scheduler.stop();
  });

  it("reports monitor failures through onError", async () => {
    vi.useFakeTimers();

    const error = new Error("Health check failed");
    const runAll = vi.fn().mockRejectedValue(error);
    const onError = vi.fn();

    const scheduler = new HealthMonitorScheduler({
      monitor: { runAll } as never,
      intervalMs: 1_000,
      onError
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(1_000);

    expect(onError).toHaveBeenCalledWith(error);

    scheduler.stop();
  });

  it("does not execute overlapping health checks", async () => {
    vi.useFakeTimers();

    let finishRun: (() => void) | undefined;

    const runAll = vi.fn(
      () =>
        new Promise<SystemHealthReport>((resolve) => {
          finishRun = () => resolve(createReport());
        })
    );

    const scheduler = new HealthMonitorScheduler({
      monitor: { runAll } as never,
      intervalMs: 1_000
    });

    scheduler.start();

    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(runAll).toHaveBeenCalledTimes(1);

    finishRun?.();
    await Promise.resolve();

    scheduler.stop();
  });
});
```
