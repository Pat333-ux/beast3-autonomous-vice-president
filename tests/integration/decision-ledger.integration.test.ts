
/**
 * BEAST System 3.0
 * Decision Ledger Integration Tests
 *
 * Phase 7: Integration, Verification, and Production Hardening
 *
 * Tests the PostgreSQL-backed decision ledger using a real
 * test database connection.
 *
 * Required environment variable:
 * TEST_DATABASE_URL
 *
 * Test framework: Vitest
 */

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import { Pool } from "pg";

import {
  PostgreSQLDecisionLedgerRepository,
} from "../../src/decisions/decision-ledger-repository";

import type {
  DecisionAuditEvent,
  DecisionRecord,
} from "../../src/decisions/decision-types";

describe("PostgreSQLDecisionLedgerRepository", () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL must point to a dedicated test database.",
    );
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
  });

  const repository = new PostgreSQLDecisionLedgerRepository(
    pool,
  );

  const testPrefix = `integration-${Date.now()}`;

  function createRecord(
    id: string,
  ): DecisionRecord {
    const now = new Date().toISOString();

    return {
      id,
      title: "Test administrative decision",
      description: "Integration test decision record.",
      category: "administrative_operations",
      priority: "medium",
      status: "received",
      requestedBy: "integration-test-user",
      requestedAt: now,
      evidence: [],
      risks: [],
      authorization: {
        status: "not_required",
      },
      createdAt: now,
      updatedAt: now,
    };
  }

  function createAuditEvent(
    decisionId: string,
    id: string,
  ): DecisionAuditEvent {
    return {
      id,
      decisionId,
      eventType: "decision_created",
      actorId: "integration-test-user",
      occurredAt: new Date().toISOString(),
      details: {
        source: "integration-test",
        verified: true,
      },
    };
  }

  beforeAll(async () => {
    await pool.query("SELECT 1");

    const result = await pool.query<{
      records_table: string | null;
      audit_table: string | null;
    }>(
      `
      SELECT
        to_regclass('public.decision_records') AS records_table,
        to_regclass('public.decision_audit_events') AS audit_table
      `,
    );

    expect(result.rows[0]?.records_table).not.toBeNull();
    expect(result.rows[0]?.audit_table).not.toBeNull();
  });

  beforeEach(async () => {
    // This suite requires a dedicated disposable test database.
    // Do not point TEST_DATABASE_URL at production.
    await pool.query(
      `
      DELETE FROM decision_audit_events
      WHERE decision_id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    await pool.query(
      `
      DELETE FROM decision_records
      WHERE id LIKE $1
      `,
      [`${testPrefix}%`],
    );
  });

  afterAll(async () => {
    await pool.query(
      `
      DELETE FROM decision_audit_events
      WHERE decision_id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    await pool.query(
      `
      DELETE FROM decision_records
      WHERE id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    await pool.end();
  });

  it("creates and retrieves a decision record", async () => {
    const record = createRecord(`${testPrefix}-create`);

    const created = await repository.create(record);

    expect(created.id).toBe(record.id);

    const retrieved = await repository.findById(record.id);

    expect(retrieved).not.toBeNull();
    expect(retrieved?.title).toBe(record.title);
    expect(retrieved?.category).toBe(
      "administrative_operations",
    );
    expect(retrieved?.status).toBe("received");
  });

  it("returns null for an unknown decision", async () => {
    const result = await repository.findById(
      `${testPrefix}-missing`,
    );

    expect(result).toBeNull();
  });

  it("updates an existing decision", async () => {
    const record = createRecord(`${testPrefix}-update`);

    await repository.create(record);

    const updated: DecisionRecord = {
      ...record,
      priority: "high",
      status: "under_review",
      updatedAt: new Date().toISOString(),
    };

    await repository.update(updated);

    const retrieved = await repository.findById(record.id);

    expect(retrieved?.priority).toBe("high");
    expect(retrieved?.status).toBe("under_review");
  });

  it("stores evidence and risk information", async () => {
    const record = createRecord(`${testPrefix}-json`);

    record.evidence = [
      {
        id: "evidence-001",
        type: "report",
        reference: "TEST-REPORT-001",
        description: "Test supporting report.",
        source: "integration-test",
        collectedAt: new Date().toISOString(),
        verified: true,
      },
    ];

    record.risks = [
      {
        category: "operational",
        description: "Possible service interruption.",
        severity: "medium",
        likelihood: "low",
        mitigation: "Maintain a fallback process.",
      },
    ];

    await repository.create(record);

    const retrieved = await repository.findById(record.id);

    expect(retrieved?.evidence).toHaveLength(1);
    expect(retrieved?.evidence[0].verified).toBe(true);
    expect(retrieved?.risks).toHaveLength(1);
    expect(retrieved?.risks[0].severity).toBe("medium");
  });

  it("appends and retrieves audit events", async () => {
    const record = createRecord(`${testPrefix}-audit`);

    await repository.create(record);

    const event = createAuditEvent(
      record.id,
      `${testPrefix}-event-001`,
    );

    await repository.appendAuditEvent(event);

    const events = await repository.getAuditEvents(record.id);

    expect(events).toHaveLength(1);
    expect(events[0].id).toBe(event.id);
    expect(events[0].actorId).toBe(event.actorId);
    expect(events[0].details.source).toBe(
      "integration-test",
    );
  });

  it("rejects an audit event for a nonexistent decision", async () => {
    const event = createAuditEvent(
      `${testPrefix}-nonexistent`,
      `${testPrefix}-orphan-event`,
    );

    await expect(
      repository.appendAuditEvent(event),
    ).rejects.toThrow();
  });

  it("filters decisions by status", async () => {
    const first = createRecord(`${testPrefix}-filter-1`);
    const second = {
      ...createRecord(`${testPrefix}-filter-2`),
      status: "under_review" as const,
    };

    await repository.create(first);
    await repository.create(second);

    const result = await repository.list({
      status: "under_review",
      limit: 20,
      offset: 0,
    });

    expect(
      result.records.some((item) => item.id === second.id),
    ).toBe(true);

    expect(
      result.records.some((item) => item.id === first.id),
    ).toBe(false);
  });

  it("returns a total decision count", async () => {
    const record = createRecord(`${testPrefix}-count`);

    await repository.create(record);

    const total = await repository.count();

    expect(total).toBeGreaterThan(0);
  });

  it("preserves audit history when a decision deletion is attempted", async () => {
    const record = createRecord(`${testPrefix}-retention`);

    await repository.create(record);

    await repository.appendAuditEvent(
      createAuditEvent(
        record.id,
        `${testPrefix}-retention-event`,
      ),
    );

    await expect(
      pool.query(
        "DELETE FROM decision_records WHERE id = $1",
        [record.id],
      ),
    ).rejects.toThrow();
  });
});
