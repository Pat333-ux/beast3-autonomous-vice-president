import test from "node:test";
import assert from "node:assert/strict";

import {
  HealthAlert,
  HealthAlertDeliveryResult,
  HealthAlertProvider,
  HealthAlertService,
} from "../../src/operations/health-alert-service.js";

import {
  SystemHealthReport,
} from "../../src/operations/service-health-monitor.js";

class FakeHealthAlertProvider implements HealthAlertProvider {
  readonly alerts: HealthAlert[] = [];
  shouldDeliver = true;

  async send(
    alert: HealthAlert,
  ): Promise<HealthAlertDeliveryResult> {
    this.alerts.push(alert);

    return this.shouldDeliver
      ? {
          delivered: true,
          providerReference: "test-delivery",
        }
      : {
          delivered: false,
          error: "Simulated notification failure",
        };
  }
}

function createReport(
  status: "healthy" | "degraded" | "unavailable",
): SystemHealthReport {
  return {
    status,
    checks: [
      {
        name: "database",
        status: status === "healthy" ? "healthy" : "unavailable",
      },
    ],
  } as SystemHealthReport;
}

test("healthy reports do not generate alerts", async () => {
  const provider = new FakeHealthAlertProvider();

  const service = new HealthAlertService({
    provider,
    createAlertId: () => "alert-healthy",
  });

  const result = await service.evaluate(
    createReport("healthy"),
  );

  assert.equal(result, null);
  assert.equal(provider.alerts.length, 0);
});

test("degraded reports generate warning alerts", async () => {
  const provider = new FakeHealthAlertProvider();

  const service = new HealthAlertService({
    provider,
    createAlertId: () => "alert-warning",
  });

  const result = await service.evaluate(
    createReport("degraded"),
  );

  assert.equal(result?.delivered, true);
  assert.equal(provider.alerts.length, 1);
  assert.equal(provider.alerts[0].severity, "warning");
  assert.deepEqual(
    provider.alerts[0].failedChecks,
    ["database"],
  );
});

test("unavailable reports generate critical alerts", async () => {
  const provider = new FakeHealthAlertProvider();

  const service = new HealthAlertService({
    provider,
    createAlertId: () => "alert-critical",
  });

  const result = await service.evaluate(
    createReport("unavailable"),
  );

  assert.equal(result?.delivered, true);
  assert.equal(provider.alerts[0].severity, "critical");
});

test("successful deliveries are throttled during cooldown", async () => {
  const provider = new FakeHealthAlertProvider();
  let currentTime = new Date("2026-12-19T12:00:00.000Z");

  const service = new HealthAlertService({
    provider,
    minimumIntervalMs: 60_000,
    clock: () => currentTime,
    createAlertId: () => "alert-throttle",
  });

  await service.evaluate(createReport("degraded"));
  await service.evaluate(createReport("degraded"));

  assert.equal(provider.alerts.length, 1);

  currentTime = new Date("2026-12-19T12:01:01.000Z");

  await service.evaluate(createReport("degraded"));

  assert.equal(provider.alerts.length, 2);
});

test("failed deliveries are not recorded as successful cooldowns", async () => {
  const provider = new FakeHealthAlertProvider();
  provider.shouldDeliver = false;

  const service = new HealthAlertService({
    provider,
    minimumIntervalMs: 60_000,
    createAlertId: () => "alert-retry",
  });

  const first = await service.evaluate(
    createReport("unavailable"),
  );

  const second = await service.evaluate(
    createReport("unavailable"),
  );

  assert.equal(first?.delivered, false);
  assert.equal(second?.delivered, false);
  assert.equal(provider.alerts.length, 2);
});

test("delivery cooldown can be reset", async () => {
  const provider = new FakeHealthAlertProvider();

  const service = new HealthAlertService({
    provider,
    minimumIntervalMs: 60_000,
    createAlertId: () => "alert-reset",
  });

  await service.evaluate(createReport("degraded"));
  service.resetDeliveryCooldown("degraded");
  await service.evaluate(createReport("degraded"));

  assert.equal(provider.alerts.length, 2);
});

test("invalid cooldown configuration is rejected", () => {
  const provider = new FakeHealthAlertProvider();

  assert.throws(
    () =>
      new HealthAlertService({
        provider,
        minimumIntervalMs: -1,
      }),
    /minimumIntervalMs/,
  );
});
