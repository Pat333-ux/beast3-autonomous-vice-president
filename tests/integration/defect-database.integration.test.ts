
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Pool } from "pg";

import { DefectRepository } from "../../src/database/defect-repository";
import { DefectService } from "../../src/validation/defect-service";
import { DefectRecord } from "../../src/validation/defect-types";

describe("Defect database integration", () => {
  let pool: Pool;
  let repository: DefectRepository;
  let service: DefectService;

  const databaseUrl = process.env.TEST_DATABASE_URL;

  const createRecord = (id: string): DefectRecord => ({
    id,
    title: "Integration test defect",
    description: "A test record used to verify database persistence.",
    severity: "medium",
    status: "open",
    createdAt: new Date().toISOString(),
    evidence: [],
  });

  beforeAll(async () => {
    if (!databaseUrl) {
      throw new Error(
        "TEST_DATABASE_URL must be configured for integration tests."
      );
    }

    pool = new Pool({
      connectionString: databaseUrl,
      max: 5,
    });

    await pool.query("SELECT 1");

    repository = new DefectRepository({ pool });
    service = new DefectService({ repository });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS defect_records (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        severity TEXT NOT NULL
          CHECK (severity IN ('critical', 'high', 'medium', 'low')),
        status TEXT NOT NULL
          CHECK (status IN ('open', 'in_progress', 'resolved')),
        created_at TIMESTAMPTZ NOT NULL,
        evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
        remediation JSONB NULL,
        verification JSONB NULL
      )
    `);
  });

  beforeEach(async () => {
    await pool.query(
      "DELETE FROM defect_records WHERE id LIKE 'integration-test-%'"
    );
  });

  afterAll(async () => {
    if (pool) {
      await pool.query(
        "DELETE FROM defect_records WHERE id LIKE 'integration-test-%'"
      );
      await pool.end();
    }
  });

  it("creates and retrieves a defect record", async () => {
    const record = createRecord("integration-test-create");

    const created = await service.create(record);
    const retrieved = await service.getById(record.id);

    expect(created.id).toBe(record.id);
    expect(retrieved).not.toBeNull();
    expect(retrieved?.title).toBe(record.title);
  });

  it("rejects duplicate defect identifiers", async () => {
    const record = createRecord("integration-test-duplicate");

    await service.create(record);

    await expect(service.create(record)).rejects.toMatchObject({
      code: "DEFECT_ALREADY_EXISTS",
    });
  });

  it("updates an existing defect record", async () => {
    const record = createRecord("integration-test-update");

    await service.create(record);

    const updated = await service.update(record.id, {
      status: "in_progress",
      severity: "high",
    });

    expect(updated?.status).toBe("in_progress");
    expect(updated?.severity).toBe("high");
  });

  it("lists stored defect records", async () => {
    await service.create(
      createRecord("integration-test-list-1")
    );

    await service.create(
      createRecord("integration-test-list-2")
    );

    const records = await service.list();

    expect(
      records.filter((record) =>
        record.id.startsWith("integration-test-list-")
      )
    ).toHaveLength(2);
  });

  it("counts stored defect records", async () => {
    await service.create(
      createRecord("integration-test-count")
    );

    expect(await service.count()).toBeGreaterThanOrEqual(1);
  });

  it("removes an existing defect record", async () => {
    const record = createRecord("integration-test-remove");

    await service.create(record);

    const removed = await service.remove(record.id);
    const retrieved = await service.getById(record.id);

    expect(removed).toBe(true);
    expect(retrieved).toBeNull();
  });

  it("returns false when removing a nonexistent record", async () => {
    const removed = await service.remove(
      "integration-test-does-not-exist"
    );

    expect(removed).toBe(false);
  });
});
