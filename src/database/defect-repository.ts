
import { Pool, type QueryResultRow } from "pg";

import type { DatabaseConfig } from "./database-config";
import type { DefectRecord } from "../validation/defect-types";

interface DefectRow extends QueryResultRow {
  id: string;
  title: string;
  description: string;
  severity: DefectRecord["severity"];
  status: DefectRecord["status"];
  created_at: Date | string;
  evidence: unknown;
  remediation: unknown;
  verification: unknown;
}

export interface DefectListOptions {
  limit?: number;
  offset?: number;
}

function parseJsonValue<T>(value: unknown, fallback: T): T {
  if (value === null || value === undefined) {
    return fallback;
  }

  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      throw new Error("A database JSON field contains invalid JSON.");
    }
  }

  return value as T;
}

function mapDefectRow(row: DefectRow): DefectRecord {
  const createdAt =
    row.created_at instanceof Date
      ? row.created_at.toISOString()
      : new Date(row.created_at).toISOString();

  const record: DefectRecord = {
    id: row.id,
    title: row.title,
    description: row.description,
    severity: row.severity,
    status: row.status,
    createdAt,
    evidence: parseJsonValue(row.evidence, []),
  };

  if (row.remediation !== null && row.remediation !== undefined) {
    record.remediation = parseJsonValue(row.remediation, undefined);
  }

  if (row.verification !== null && row.verification !== undefined) {
    record.verification = parseJsonValue(row.verification, undefined);
  }

  return record;
}

/**
 * Creates a PostgreSQL connection pool using the application's
 * validated database configuration.
 */
export function createDefectDatabasePool(
  config: DatabaseConfig,
): Pool {
  return new Pool({
    host: config.host,
    port: config.port,
    database: config.database,
    user: config.username,
    password: config.password,
    ssl: config.ssl,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
    max: config.maxConnections,
  });
}

/**
 * Provides persistent storage for BEAST 3.0 defect records.
 *
 * The database schema is established by:
 * database/migrations/001_create_defect_records.sql
 */
export class DefectRepository {
  constructor(private readonly pool: Pool) {}

  /**
   * Save a new defect record.
   * Returns the saved record.
   */
  async create(record: DefectRecord): Promise<DefectRecord> {
    const result = await this.pool.query<DefectRow>(
      `
        INSERT INTO defect_records (
          id,
          title,
          description,
          severity,
          status,
          created_at,
          evidence,
          remediation,
          verification
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING *
      `,
      [
        record.id,
        record.title,
        record.description,
        record.severity,
        record.status,
        record.createdAt,
        JSON.stringify(record.evidence),
        record.remediation === undefined
          ? null
          : JSON.stringify(record.remediation),
        record.verification === undefined
          ? null
          : JSON.stringify(record.verification),
      ],
    );

    return mapDefectRow(result.rows[0]);
  }

  /**
   * Retrieve one defect by its unique identifier.
   * Returns null when no matching record exists.
   */
  async getById(id: string): Promise<DefectRecord | null> {
    const result = await this.pool.query<DefectRow>(
      `
        SELECT *
        FROM defect_records
        WHERE id = $1
        LIMIT 1
      `,
      [id],
    );

    return result.rows.length > 0
      ? mapDefectRow(result.rows[0])
      : null;
  }

  /**
   * Retrieve defect records in newest-first order.
   */
  async list(
    options: DefectListOptions = {},
  ): Promise<DefectRecord[]> {
    const limit = options.limit ?? 100;
    const offset = options.offset ?? 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
      throw new Error("Limit must be an integer between 1 and 1000.");
    }

    if (!Number.isInteger(offset) || offset < 0) {
      throw new Error("Offset must be a non-negative integer.");
    }

    const result = await this.pool.query<DefectRow>(
      `
        SELECT *
        FROM defect_records
        ORDER BY created_at DESC, id ASC
        LIMIT $1 OFFSET $2
      `,
      [limit, offset],
    );

    return result.rows.map(mapDefectRow);
  }

  /**
   * Replace the stored values for an existing defect.
   * Returns null when the record does not exist.
   */
  async update(
    record: DefectRecord,
  ): Promise<DefectRecord | null> {
    const result = await this.pool.query<DefectRow>(
      `
        UPDATE defect_records
        SET
          title = $2,
          description = $3,
          severity = $4,
          status = $5,
          created_at = $6,
          evidence = $7,
          remediation = $8,
          verification = $9
        WHERE id = $1
        RETURNING *
      `,
      [
        record.id,
        record.title,
        record.description,
        record.severity,
        record.status,
        record.createdAt,
        JSON.stringify(record.evidence),
        record.remediation === undefined
          ? null
          : JSON.stringify(record.remediation),
        record.verification === undefined
          ? null
          : JSON.stringify(record.verification),
      ],
    );

    return result.rows.length > 0
      ? mapDefectRow(result.rows[0])
      : null;
  }

  /**
   * Remove a defect record by identifier.
   * Returns true if a record was deleted.
   */
  async remove(id: string): Promise<boolean> {
    const result = await this.pool.query(
      `
        DELETE FROM defect_records
        WHERE id = $1
      `,
      [id],
    );

    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Release the PostgreSQL connection pool.
   * Call this during application shutdown.
   */
  async close(): Promise<void> {
    await this.pool.end();
  }
}
