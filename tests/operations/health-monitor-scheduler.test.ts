import test from "node:test";
import assert from "node:assert/strict";

import {
  HealthMonitorScheduler,
} from "../../src/operations/health-monitor-scheduler.js";

import {
  HealthAlertService,
} from "../../src/operations/health-alert-service.js";

import {
  ServiceHealthMonitor,
  SystemHealthReport,
} from "../../src/operations/service-health-monitor.js";

function createReport(
  status: "healthy" | "degraded" | "unavailable" = "healthy",
): SystemHealthReport {
  return {
    status,
    checks: [],
  } as SystemHealthReport;
}

function createMonitor(
  runAll: () => Promise<SystemHealthReport>,
): ServiceHealthMonitor {
  return {
    runAll,
  } as unknown as ServiceHealthMonitor;
}

function createAlertService(): HealthAlertService {
  return {
    evaluate: async () => null,
  } as unknown as HealthAlertService;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

test("scheduler executes a health check when started", async () => {
  let executions = 0;

  const scheduler = new HealthMonitorScheduler({
    monitor: createMonitor(async () => {
      executions += 1;
      return createReport();
    }),
    alertService: createAlertService(),
    intervalMs: 10_000,
  });

  scheduler.start();

  await wait(20);
  await scheduler.stop();

  assert.equal(executions, 1);
  assert.equal(scheduler.isRunning(), false);
});

test("scheduler does not start duplicate timers", async () => {
  let executions = 0;

  const scheduler = new HealthMonitorScheduler({
    monitor: createMonitor(async () => {
      executions += 1;
      return createReport();
    }),
    alertService: createAlertService(),
    intervalMs: 10_000,
  });

  scheduler.start();
  scheduler.start();

  await wait(20);
  await scheduler.stop();

  assert.equal(executions, 1);
});

test("scheduler does not overlap health checks", async () => {
  let executions = 0;

  const scheduler = new HealthMonitorScheduler({
    monitor: createMonitor(async () => {
      executions += 1;
      await wait(80);
      return createReport();
    }),
    alertService: createAlertService(),
    intervalMs: 1_000,
  });

  scheduler.start();

  await wait(30);
  await scheduler.stop();

  assert.equal(executions, 1);
});

test("scheduler sends reports to the report callback", async () => {
  let receivedReport: SystemHealthReport | undefined;

  const expectedReport = createReport("degraded");

  const scheduler = new HealthMonitorScheduler({
    monitor: createMonitor(async () => expectedReport),
    alertService: createAlertService(),
    intervalMs: 10_000,
    onReport: (report) => {
      receivedReport = report;
    },
  });

  scheduler.start();

  await wait(20);
  await scheduler.stop();

  assert.equal(receivedReport, expectedReport);
});

test("scheduler reports monitoring errors", async () => {
  let reportedError: Error | undefined;

  const scheduler = new HealthMonitorScheduler({
    monitor: createMonitor(async () => {
      throw new Error("Simulated monitoring failure");
    }),
    alertService: createAlertService(),
    intervalMs: 10_000,
    onError: (error) => {
      reportedError = error;
    },
  });

  scheduler.start();

  await wait(20);
  await scheduler.stop();

  assert.equal(
    reportedError?.message,
    "Simulated monitoring failure",
  );
});

test("scheduler rejects intervals below one second", () => {
  assert.throws(
    () =>
      new HealthMonitorScheduler({
        monitor: createMonitor(async () => createReport()),
        alertService: createAlertService(),
        intervalMs: 500,
      }),
    /at least 1000 milliseconds/,
  );
});

test("scheduler can be restarted after stopping", async () => {
  let executions = 0;

  const scheduler = new HealthMonitorScheduler({
    monitor: createMonitor(async () => {
      executions += 1;
      return createReport();
    }),
    alertService: createAlertService(),
    intervalMs: 10_000,
  });

  scheduler.start();
  await wait(20);
  await scheduler.stop();

  scheduler.start();
  await wait(20);
  await scheduler.stop();

  assert.equal(executions, 2);
});
