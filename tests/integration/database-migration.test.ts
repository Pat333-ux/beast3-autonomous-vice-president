
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

describe("BEAST 3.0 database migrations", () => {
  let pool: Pool;

  beforeAll(async () => {
    if (!TEST_DATABASE_URL) {
      throw new Error(
        "TEST_DATABASE_URL is required for database migration tests."
      );
    }

    if (
      !/^(localhost|127\.0\.0\.1)(:\d+)?\//.test(
        new URL(TEST_DATABASE_URL).host + "/"
      ) &&
      process.env.ALLOW_NONLOCAL_TEST_DATABASE !== "true"
    ) {
      throw new Error(
        "Tests must use a local isolated database unless explicitly authorized."
      );
    }

    pool = new Pool({
      connectionString: TEST_DATABASE_URL,
      max: 3,
      connectionTimeoutMillis: 5000
    });

    await pool.query("SELECT 1");
  });

  afterAll(async () => {
    await pool?.end();
  });

  it("connects to the isolated PostgreSQL test database", async () => {
    const result = await pool.query("SELECT current_database() AS name");

    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].name).toBeTruthy();
  });

  it("supports database transactions", async () => {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");
      await client.query(
        "CREATE TEMP TABLE migration_transaction_test (id INTEGER)"
      );

      await client.query(
        "INSERT INTO migration_transaction_test (id) VALUES (1)"
      );

      const result = await client.query(
        "SELECT id FROM migration_transaction_test"
      );

      expect(result.rows[0].id).toBe(1);

      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("supports rollback after an unsuccessful operation", async () => {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      await client.query(
        "CREATE TEMP TABLE migration_rollback_test (id INTEGER)"
      );

      await client.query(
        "INSERT INTO migration_rollback_test (id) VALUES (1)"
      );

      await client.query("ROLLBACK");

      const result = await client.query(
        "SELECT to_regclass('pg_temp.migration_rollback_test') AS table_name"
      );

      expect(result.rows[0].table_name).toBeNull();
    } finally {
      client.release();
    }
  });

  it("supports migration tracking records", async () => {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      await client.query(`
        CREATE TEMP TABLE migration_tracking_test (
          version VARCHAR(100) PRIMARY KEY,
          checksum VARCHAR(128) NOT NULL,
          applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await client.query(
        `INSERT INTO migration_tracking_test (version, checksum)
         VALUES ($1, $2)`,
        ["001_test_migration", "test-checksum"]
      );

      const result = await client.query(
        `SELECT version, checksum
         FROM migration_tracking_test
         WHERE version = $1`,
        ["001_test_migration"]
      );

      expect(result.rows).toHaveLength(1);
      expect(result.rows[0].checksum).toBe("test-checksum");

      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("rejects duplicate migration tracking versions", async () => {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      await client.query(`
        CREATE TEMP TABLE migration_duplicate_test (
          version VARCHAR(100) PRIMARY KEY
        )
      `);

      await client.query(
        "INSERT INTO migration_duplicate_test (version) VALUES ($1)",
        ["001_test"]
      );

      await expect(
        client.query(
          "INSERT INTO migration_duplicate_test (version) VALUES ($1)",
          ["001_test"]
        )
      ).rejects.toMatchObject({
        code: "23505"
      });

      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("verifies that the PostgreSQL server supports advisory locks", async () => {
    const result = await pool.query(
      "SELECT pg_try_advisory_lock($1) AS acquired",
      [730031]
    );

    expect(result.rows[0].acquired).toBe(true);

    const unlock = await pool.query(
      "SELECT pg_advisory_unlock($1) AS released",
      [730031]
    );

    expect(unlock.rows[0].released).toBe(true);
  });
});
