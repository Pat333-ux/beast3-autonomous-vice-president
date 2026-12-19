```typescript
import type { QueryResultRow } from "pg";

import {
  type DatabaseConnection,
} from "./connection.js";

import type {
  DefectEvidence,
  DefectRecord,
  DefectRemediation,
  DefectVerification,
} from "../validation/defect-types.js";

interface DefectDatabaseRow extends QueryResultRow {
  defect_id: string;
  title: string;
  description: string;
  discovered_at: Date | string;
  repository: string;
  commit_reference: string | null;
  affected_component: string;
  affected_file: string | null;
  severity: DefectRecord["severity"];
  status: DefectRecord["status"];
  expected_behavior: string;
  observed_behavior: string;
  evidence: DefectEvidence[];
  remediation: DefectRemediation | null;
  verification: DefectVerification;
  reviewer: string | null;
  closed_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

export interface DefectRepositoryOptions {
  database: DatabaseConnection;
}

export class DefectRepository {
  private readonly database: DatabaseConnection;

  constructor(options: DefectRepositoryOptions) {
    if (!options?.database) {
      throw new Error(
        "DefectRepository requires a shared DatabaseConnection.",
      );
    }

    this.database = options.database;
  }

  async create(record: DefectRecord): Promise<DefectRecord> {
    const result = await this.database.query<DefectDatabaseRow>(
      `
        INSERT INTO defect_records (
          defect_id,
          title,
          description,
          discovered_at,
          repository,
          commit_reference,
          affected_component,
          affected_file,
          severity,
          status,
          expected_behavior,
          observed_behavior,
          evidence,
          remediation,
          verification,
          reviewer,
          closed_at,
          created_at,
          updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
          $11, $12, $13, $14, $15, $16, $17, $18, $19
        )
        RETURNING *;
      `,
      [
        record.defectId,
        record.title,
        record.description,
        record.discoveredAt,
        record.repository,
        record.commitReference ?? null,
        record.affectedComponent,
        record.affectedFile ?? null,
        record.severity,
        record.status,
        record.expectedBehavior,
        record.observedBehavior,
        JSON.stringify(record.evidence),
        record.remediation
          ? JSON.stringify(record.remediation)
          : null,
        JSON.stringify(record.verification),
        record.reviewer ?? null,
        record.closedAt ?? null,
        record.createdAt,
        record.updatedAt,
      ],
    );

    const row = result.rows[0];

    if (!row) {
      throw new Error("Defect creation returned no database record.");
    }

    return this.mapRow(row);
  }

  async getById(defectId: string): Promise<DefectRecord | null> {
    const result = await this.database.query<DefectDatabaseRow>(
      `
        SELECT *
        FROM defect_records
        WHERE defect_id = $1;
      `,
      [defectId],
    );

    const row = result.rows[0];

    return row ? this.mapRow(row) : null;
  }

  async list(): Promise<DefectRecord[]> {
    const result = await this.database.query<DefectDatabaseRow>(
      `
        SELECT *
        FROM defect_records
        ORDER BY
          CASE severity
            WHEN 'critical' THEN 1
            WHEN 'high' THEN 2
            WHEN 'moderate' THEN 3
            WHEN 'low' THEN 4
          END,
          discovered_at DESC;
      `,
    );

    return result.rows.map((row) => this.mapRow(row));
  }

  async update(
    defectId: string,
    changes: Partial<Omit<DefectRecord, "defectId">>,
  ): Promise<DefectRecord | null> {
    return this.database.transaction(async (client) => {
      const existingResult = await client.query<DefectDatabaseRow>(
        `
          SELECT *
          FROM defect_records
          WHERE defect_id = $1
          FOR UPDATE;
        `,
        [defectId],
      );

      const existingRow = existingResult.rows[0];

      if (!existingRow) {
        return null;
      }

      const existing = this.mapRow(existingRow);

      const updated: DefectRecord = {
        ...existing,
        ...changes,
        defectId,
        updatedAt: new Date().toISOString(),
      };

      const result = await client.query<DefectDatabaseRow>(
        `
          UPDATE defect_records
          SET
            title = $2,
            description = $3,
            discovered_at = $4,
            repository = $5,
            commit_reference = $6,
            affected_component = $7,
            affected_file = $8,
            severity = $9,
            status = $10,
            expected_behavior = $11,
            observed_behavior = $12,
            evidence = $13,
            remediation = $14,
            verification = $15,
            reviewer = $16,
            closed_at = $17
          WHERE defect_id = $1
          RETURNING *;
        `,
        [
          defectId,
          updated.title,
          updated.description,
          updated.discoveredAt,
          updated.repository,
          updated.commitReference ?? null,
          updated.affectedComponent,
          updated.affectedFile ?? null,
          updated.severity,
          updated.status,
          updated.expectedBehavior,
          updated.observedBehavior,
          JSON.stringify(updated.evidence),
          updated.remediation
            ? JSON.stringify(updated.remediation)
            : null,
          JSON.stringify(updated.verification),
          updated.reviewer ?? null,
          updated.closedAt ?? null,
        ],
      );

      const row = result.rows[0];

      if (!row) {
        throw new Error("Defect update returned no database record.");
      }

      return this.mapRow(row);
    });
  }

  async remove(defectId: string): Promise<boolean> {
    const result = await this.database.query(
      `
        DELETE FROM defect_records
        WHERE defect_id = $1;
      `,
      [defectId],
    );

    return (result.rowCount ?? 0) > 0;
  }

  async count(): Promise<number> {
    const result = await this.database.query<{ count: string }>(
      `
        SELECT COUNT(*)::text AS count
        FROM defect_records;
      `,
    );

    const row = result.rows[0];

    if (!row) {
      throw new Error("Defect count query returned no result.");
    }

    const count = Number(row.count);

    if (!Number.isSafeInteger(count) || count < 0) {
      throw new Error("Database returned an invalid defect count.");
    }

    return count;
  }

  private mapRow(row: DefectDatabaseRow): DefectRecord {
    return {
      defectId: row.defect_id,
      title: row.title,
      description: row.description,
      discoveredAt: this.toISOString(row.discovered_at),
      repository: row.repository,
      ...(row.commit_reference !== null
        ? { commitReference: row.commit_reference }
        : {}),
      affectedComponent: row.affected_component,
      ...(row.affected_file !== null
        ? { affectedFile: row.affected_file }
        : {}),
      severity: row.severity,
      status: row.status,
      expectedBehavior: row.expected_behavior,
      observedBehavior: row.observed_behavior,
      evidence: row.evidence,
      ...(row.remediation !== null
        ? { remediation: row.remediation }
        : {}),
      verification: row.verification,
      ...(row.reviewer !== null
        ? { reviewer: row.reviewer }
        : {}),
      ...(row.closed_at !== null
        ? { closedAt: this.toISOString(row.closed_at) }
        : {}),
      createdAt: this.toISOString(row.created_at),
      updatedAt: this.toISOString(row.updated_at),
    };
  }

  private toISOString(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);

    if (Number.isNaN(date.getTime())) {
      throw new Error("Database returned an invalid timestamp.");
    }

    return date.toISOString();
  }
}
```
