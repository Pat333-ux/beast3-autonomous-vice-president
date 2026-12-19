import test from "node:test";
import assert from "node:assert/strict";

import {
  createHealthMonitor,
} from "../../src/operations/create-health-monitor.js";

import {
  HealthAlert,
  HealthAlertProvider,
  HealthAlertDeliveryResult,
} from "../../src/operations/health-alert-service.js";

class TestAlertProvider implements HealthAlertProvider {
  readonly alerts: HealthAlert[] = [];

  async send(
    alert: HealthAlert,
  ): Promise<HealthAlertDeliveryResult> {
    this.alerts.push(alert);

    return {
      delivered: true,
      providerReference: "factory-test-delivery",
    };
  }
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("factory creates all monitoring components", async () => {
  const provider = new TestAlertProvider();

  const runtime = createHealthMonitor({
    checks: [],
    alertProvider: provider,
    intervalMs: 10_000,
  });

  assert.ok(runtime.monitor);
  assert.ok(runtime.alertService);
  assert.ok(runtime.scheduler);

  await runtime.stop();
});

test("factory runtime starts and stops", async () => {
  const provider = new TestAlertProvider();

  const runtime = createHealthMonitor({
    checks: [],
    alertProvider: provider,
    intervalMs: 10_000,
  });

  runtime.start();

  assert.equal(runtime.scheduler.isRunning(), true);

  await wait(20);
  await runtime.stop();

  assert.equal(runtime.scheduler.isRunning(), false);
});

test("factory uses the configured monitoring interval", async () => {
  const provider = new TestAlertProvider();

  assert.throws(
    () =>
      createHealthMonitor({
        checks: [],
        alertProvider: provider,
        intervalMs: 500,
      }),
    /at least 1000 milliseconds/,
  );
});

test("factory rejects a missing alert provider", () => {
  assert.throws(
    () =>
      createHealthMonitor({
        checks: [],
        alertProvider: undefined as unknown as HealthAlertProvider,
      }),
    /alert provider is required/i,
  );
});

test("factory exposes the configured health monitor", async () => {
  const provider = new TestAlertProvider();

  const runtime = createHealthMonitor({
    checks: [],
    alertProvider: provider,
  });

  const report = await runtime.monitor.runAll();

  assert.equal(report.status, "healthy");
  assert.equal(report.checks.length, 0);

  await runtime.stop();
});

test("factory runtime can be stopped more than once", async () => {
  const provider = new TestAlertProvider();

  const runtime = createHealthMonitor({
    checks: [],
    alertProvider: provider,
    intervalMs: 10_000,
  });

  runtime.start();

  await wait(20);
  await runtime.stop();
  await runtime.stop();

  assert.equal(runtime.scheduler.isRunning(), false);
});
