
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import { Pool } from "pg";

import {
  registerServices,
  closeRegisteredServices,
  RegisteredServices,
} from "../../src/services/register-services";

import {
  loadDatabaseConfig,
} from "../../src/database/database-config";

import {
  ApplicationHealth,
} from "../../src/health/application-health";

import {
  ApplicationErrorHandler,
  createConsoleErrorLogger,
} from "../../src/errors/error-handler";

import {
  AppError,
} from "../../src/errors/app-error";

describe("BEAST application integration", () => {
  let services: RegisteredServices;
  let health: ApplicationHealth;
  let errorHandler: ApplicationErrorHandler;

  beforeAll(async () => {
    if (!process.env.TEST_DATABASE_URL) {
      throw new Error(
        "TEST_DATABASE_URL is required for application integration tests."
      );
    }

    const testUrl = new URL(process.env.TEST_DATABASE_URL);

    process.env.DB_HOST = testUrl.hostname;
    process.env.DB_PORT = testUrl.port || "5432";
    process.env.DB_NAME = decodeURIComponent(
      testUrl.pathname.replace(/^\//, "")
    );
    process.env.DB_USER = decodeURIComponent(
      testUrl.username
    );
    process.env.DB_PASSWORD = decodeURIComponent(
      testUrl.password
    );
    process.env.DB_SSL = "false";

    const databaseConfig = loadDatabaseConfig();

    services = await registerServices({
      databaseConfig,
    });

    health = new ApplicationHealth({
      database: services.database,
    });

    errorHandler = new ApplicationErrorHandler({
      logger: createConsoleErrorLogger(),
    });
  });

  afterAll(async () => {
    if (services) {
      await closeRegisteredServices(services);
    }
  });

  it("registers the database and defect services", () => {
    expect(services.database).toBeInstanceOf(Pool);
    expect(services.defectRepository).toBeDefined();
    expect(services.defectService).toBeDefined();
  });

  it("confirms that the database connection works", async () => {
    const result = await services.database.query("SELECT 1");

    expect(result.rowCount).toBe(1);
  });

  it("reports a healthy application database connection", async () => {
    const report = await health.check();

    expect(report.application).toBe(
      "BEAST 3.0 Autonomous Vice President"
    );

    expect(report.checks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          component: "postgresql",
          status: "healthy",
        }),
      ])
    );
  });

  it("provides the defect service through registration", async () => {
    const count = await services.defectService.count();

    expect(typeof count).toBe("number");
    expect(count).toBeGreaterThanOrEqual(0);
  });

  it("returns safe responses for known application errors", async () => {
    const error = new AppError({
      code: "VALIDATION_ERROR",
      message: "The submitted record is invalid.",
      statusCode: 400,
      severity: "low",
    });

    const response = await errorHandler.handle(error);

    expect(response.statusCode).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
    expect(response.body.error.message).toBe(
      "The submitted record is invalid."
    );
  });

  it("does not expose unexpected internal exception messages", async () => {
    const error = new Error(
      "Sensitive internal diagnostic information"
    );

    const response = await errorHandler.handle(error);

    expect(response.statusCode).toBe(500);

    expect(response.body.error.message).not.toContain(
      "Sensitive internal diagnostic information"
    );
  });

  it("keeps database connectivity available during health checks", async () => {
    await health.check();

    const result = await services.database.query("SELECT 1");

    expect(result.rowCount).toBe(1);
  });
});
