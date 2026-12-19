
import { Pool, PoolClient } from "pg";
import { createHash } from "crypto";
import { promises as fs } from "fs";
import path from "path";

interface MigrationFile {
  filename: string;
  fullPath: string;
  checksum: string;
  sql: string;
}

interface AppliedMigration {
  filename: string;
  checksum: string;
  applied_at: Date;
}

interface MigrationResult {
  filename: string;
  status: "APPLIED" | "ALREADY_APPLIED" | "FAILED";
  message: string;
}

const MIGRATIONS_DIRECTORY = path.resolve(
  process.cwd(),
  "database",
  "migrations"
);

const MIGRATION_TABLE = "schema_migrations";

function requiredEnvironmentVariable(name: string): string {
  const value = process.env[name];

  if (!value || value.trim().length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }

  return value;
}

function calculateChecksum(content: string): string {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

function validateMigrationFilename(filename: string): boolean {
  return /^\d{3,}_[a-z0-9_-]+\.sql$/.test(filename);
}

async function loadMigrationFiles(): Promise<MigrationFile[]> {
  const entries = await fs.readdir(MIGRATIONS_DIRECTORY, {
    withFileTypes: true
  });

  const filenames = entries
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith(".sql")
    )
    .map((entry) => entry.name)
    .sort();

  const migrations: MigrationFile[] = [];

  for (const filename of filenames) {
    if (!validateMigrationFilename(filename)) {
      throw new Error(
        `Invalid migration filename: ${filename}. ` +
        "Expected format: 001_description.sql"
      );
    }

    const fullPath = path.join(MIGRATIONS_DIRECTORY, filename);
    const sql = await fs.readFile(fullPath, "utf8");

    if (!sql.trim()) {
      throw new Error(`Migration file is empty: ${filename}`);
    }

    migrations.push({
      filename,
      fullPath,
      checksum: calculateChecksum(sql),
      sql
    });
  }

  for (let index = 1; index < migrations.length; index++) {
    if (
      migrations[index - 1].filename ===
      migrations[index].filename
    ) {
      throw new Error("Duplicate migration filename detected.");
    }
  }

  return migrations;
}

async function ensureMigrationTable(
  client: PoolClient
): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS ${MIGRATION_TABLE} (
      id BIGSERIAL PRIMARY KEY,
      filename VARCHAR(255) NOT NULL UNIQUE,
      checksum CHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      applied_by VARCHAR(255) NOT NULL
    )
  `);
}

async function acquireMigrationLock(
  client: PoolClient
): Promise<void> {
  await client.query(
    "SELECT pg_advisory_lock($1, $2)",
    [31003, 1]
  );
}

async function releaseMigrationLock(
  client: PoolClient
): Promise<void> {
  await client.query(
    "SELECT pg_advisory_unlock($1, $2)",
    [31003, 1]
  );
}

async function getAppliedMigrations(
  client: PoolClient
): Promise<Map<string, AppliedMigration>> {
  const result = await client.query<AppliedMigration>(`
    SELECT filename, checksum, applied_at
    FROM ${MIGRATION_TABLE}
    ORDER BY filename ASC
  `);

  return new Map(
    result.rows.map((migration) => [
      migration.filename,
      migration
    ])
  );
}

async function applyMigration(
  client: PoolClient,
  migration: MigrationFile,
  appliedBy: string
): Promise<MigrationResult> {
  await client.query("BEGIN");

  try {
    await client.query(migration.sql);

    await client.query(
      `
        INSERT INTO ${MIGRATION_TABLE}
          (filename, checksum, applied_by)
        VALUES ($1, $2, $3)
      `,
      [
        migration.filename,
        migration.checksum,
        appliedBy
      ]
    );

    await client.query("COMMIT");

    return {
      filename: migration.filename,
      status: "APPLIED",
      message: "Migration applied successfully."
    };
  } catch (error) {
    await client.query("ROLLBACK");

    return {
      filename: migration.filename,
      status: "FAILED",
      message:
        error instanceof Error
          ? error.message
          : "Unknown migration error."
    };
  }
}

async function verifyMigrationHistory(
  migrations: MigrationFile[],
  applied: Map<string, AppliedMigration>
): Promise<void> {
  const currentFiles = new Set(
    migrations.map((migration) => migration.filename)
  );

  for (const migration of migrations) {
    const existing = applied.get(migration.filename);

    if (!existing) {
      continue;
    }

    if (existing.checksum !== migration.checksum) {
      throw new Error(
        `Migration checksum mismatch: ${migration.filename}. ` +
        "Previously applied migrations must not be modified."
      );
    }
  }

  for (const filename of applied.keys()) {
    if (!currentFiles.has(filename)) {
      throw new Error(
        `Applied migration is missing from source: ${filename}`
      );
    }
  }
}

async function runMigrations(): Promise<void> {
  const databaseUrl = requiredEnvironmentVariable("DATABASE_URL");
  const appliedBy = process.env.MIGRATION_ACTOR || "deployment-operator";

  if (process.env.NODE_ENV === "production") {
    if (process.env.DATABASE_SSL !== "true") {
      throw new Error(
        "Production migrations require DATABASE_SSL=true."
      );
    }
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl:
      process.env.DATABASE_SSL === "true"
        ? { rejectUnauthorized: true }
        : false,
    max: 1,
    connectionTimeoutMillis: 10000
  });

  const client = await pool.connect();

  try {
    await acquireMigrationLock(client);
    await ensureMigrationTable(client);

    const migrations = await loadMigrationFiles();
    const applied = await getAppliedMigrations(client);

    await verifyMigrationHistory(migrations, applied);

    const results: MigrationResult[] = [];

    for (const migration of migrations) {
      if (applied.has(migration.filename)) {
        results.push({
          filename: migration.filename,
          status: "ALREADY_APPLIED",
          message: "Migration previously applied and verified."
        });

        continue;
      }

      const result = await applyMigration(
        client,
        migration,
        appliedBy
      );

      results.push(result);

      if (result.status === "FAILED") {
        throw new Error(
          `Migration failed: ${migration.filename}: ${result.message}`
        );
      }
    }

    for (const result of results) {
      process.stdout.write(
        `${result.status}: ${result.filename} — ${result.message}\n`
      );
    }

    process.stdout.write(
      `Migration process completed. ` +
      `${results.filter((result) => result.status === "APPLIED").length} ` +
      "new migration(s) applied.\n"
    );
  } finally {
    try {
      await releaseMigrationLock(client);
    } finally {
      client.release();
      await pool.end();
    }
  }
}

runMigrations().catch((error: unknown) => {
  process.stderr.write(
    `Database migration failure: ${
      error instanceof Error ? error.message : "Unknown error"
    }\n`
  );

  process.exitCode = 1;
});
