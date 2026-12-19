
import { Pool, QueryResultRow } from "pg";

import {
  DefectRecord,
  DefectSeverity,
  DefectStatus,
} from "../validation/defect-types";

export interface DefectRepositoryOptions {
  pool: Pool;
}

interface DefectDatabaseRow extends QueryResultRow {
  id: string;
  title: string;
  description: string;
  severity: DefectSeverity;
  status: DefectStatus;
  created_at: Date | string;
  evidence: unknown;
  remediation: unknown | null;
  verification: unknown | null;
}

export class DefectRepository {
  private readonly pool: Pool;

  constructor(options: DefectRepositoryOptions) {
    this.pool = options.pool;
  }

  async create(record: DefectRecord): Promise<DefectRecord> {
    const query = `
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
    `;

    const values = [
      record.id,
      record.title,
      record.description,
      record.severity,
      record.status,
      record.createdAt,
      JSON.stringify(record.evidence),
      record.remediation
        ? JSON.stringify(record.remediation)
        : null,
      record.verification
        ? JSON.stringify(record.verification)
        : null,
    ];

    const result = await this.pool.query<DefectDatabaseRow>(
      query,
      values
    );

    return this.mapRow(result.rows[0]);
  }

  async getById(id: string): Promise<DefectRecord | null> {
    const result = await this.pool.query<DefectDatabaseRow>(
      "SELECT * FROM defect_records WHERE id = $1",
      [id]
    );

    if (result.rows.length === 0) {
      return null;
    }

    return this.mapRow(result.rows[0]);
  }

  async list(): Promise<DefectRecord[]> {
    const result = await this.pool.query<DefectDatabaseRow>(
      `SELECT * FROM defect_records ORDER BY created_at DESC`
    );

    return result.rows.map((row) => this.mapRow(row));
  }

  async update(
    id: string,
    changes: Partial<Omit<DefectRecord, "id">>
  ): Promise<DefectRecord | null> {
    const existing = await this.getById(id);

    if (!existing) {
      return null;
    }

    const updated: DefectRecord = {
      ...existing,
      ...changes,
      id: existing.id,
    };

    const query = `
      UPDATE defect_records
      SET
        title = $2,
        description = $3,
        severity = $4,
        status = $5,
        evidence = $6,
        remediation = $7,
        verification = $8
      WHERE id = $1
      RETURNING *
    `;

    const values = [
      id,
      updated.title,
      updated.description,
      updated.severity,
      updated.status,
      JSON.stringify(updated.evidence),
      updated.remediation
        ? JSON.stringify(updated.remediation)
        : null,
      updated.verification
        ? JSON.stringify(updated.verification)
        : null,
    ];

    const result = await this.pool.query<DefectDatabaseRow>(
      query,
      values
    );

    return result.rows.length > 0
      ? this.mapRow(result.rows[0])
      : null;
  }

  async remove(id: string): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM defect_records WHERE id = $1",
      [id]
    );

    return result.rowCount !== null && result.rowCount > 0;
  }

  async count(): Promise<number> {
    const result = await this.pool.query<{ count: string }>(
      "SELECT COUNT(*) AS count FROM defect_records"
    );

    return Number(result.rows[0].count);
  }

  private mapRow(row: DefectDatabaseRow): DefectRecord {
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      severity: row.severity,
      status: row.status,
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : new Date(row.created_at).toISOString(),
      evidence: row.evidence as DefectRecord["evidence"],
      ...(row.remediation !== null
        ? {
            remediation:
              row.remediation as DefectRecord["remediation"],
          }
        : {}),
      ...(row.verification !== null
        ? {
            verification:
              row.verification as DefectRecord["verification"],
          }
        : {}),
    };
  }
}
