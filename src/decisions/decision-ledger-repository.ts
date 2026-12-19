
import type {
  DecisionAuditEvent,
  DecisionRecord,
  DecisionStatus,
  DecisionPriority,
} from "./decision-types";

export interface DecisionLedgerFilter {
  status?: DecisionStatus;
  priority?: DecisionPriority;
  requestedBy?: string;
  assignedTo?: string;
  limit?: number;
  offset?: number;
}

export interface DecisionLedgerPage {
  records: DecisionRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface DecisionLedgerRepository {
  create(record: DecisionRecord): Promise<DecisionRecord>;

  findById(id: string): Promise<DecisionRecord | undefined>;

  update(record: DecisionRecord): Promise<DecisionRecord>;

  list(
    filter?: DecisionLedgerFilter
  ): Promise<DecisionLedgerPage>;

  appendAuditEvent(
    event: DecisionAuditEvent
  ): Promise<void>;

  getAuditEvents(
    decisionId: string
  ): Promise<DecisionAuditEvent[]>;

  count(): Promise<number>;
}

/**
 * Minimal PostgreSQL query interfaces.
 *
 * These interfaces allow the repository to use a compatible
 * PostgreSQL client without coupling this file to application
 * startup configuration.
 */
export interface PostgreSQLQueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

export interface PostgreSQLClient {
  query<T = Record<string, unknown>>(
    sql: string,
    parameters?: unknown[]
  ): Promise<PostgreSQLQueryResult<T>>;
}

interface DecisionDatabaseRow {
  id: string;
  title: string;
  description: string;
  category: string;
  priority: string;
  status: string;
  requested_by: string;
  requested_at: string | Date;
  evidence: unknown;
  risks: unknown;
  recommendation: unknown;
  authorization: unknown;
  assigned_to: string | null;
  due_at: string | Date | null;
  created_at: string | Date;
  updated_at: string | Date;
}

interface AuditDatabaseRow {
  id: string;
  decision_id: string;
  event_type: string;
  actor_id: string;
  occurred_at: string | Date;
  details: unknown;
}

function toIsoString(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);

  if (!Number.isFinite(date.getTime())) {
    throw new Error("Database returned an invalid timestamp.");
  }

  return date.toISOString();
}

function parseJson<T>(value: unknown, field: string): T {
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      throw new Error(`Database returned invalid JSON for ${field}.`);
    }
  }

  if (value === null || value === undefined) {
    throw new Error(`Database returned missing JSON for ${field}.`);
  }

  return value as T;
}

function mapDecisionRow(row: DecisionDatabaseRow): DecisionRecord {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category as DecisionRecord["category"],
    priority: row.priority as DecisionPriority,
    status: row.status as DecisionStatus,
    requestedBy: row.requested_by,
    requestedAt: toIsoString(row.requested_at),
    evidence: parseJson(row.evidence, "evidence"),
    risks: parseJson(row.risks, "risks"),
    ...(row.recommendation === null
      ? {}
      : {
          recommendation: parseJson(
            row.recommendation,
            "recommendation"
          ),
        }),
    authorization: parseJson(
      row.authorization,
      "authorization"
    ),
    ...(row.assigned_to
      ? { assignedTo: row.assigned_to }
      : {}),
    ...(row.due_at
      ? { dueAt: toIsoString(row.due_at) }
      : {}),
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function mapAuditRow(row: AuditDatabaseRow): DecisionAuditEvent {
  return {
    id: row.id,
    decisionId: row.decision_id,
    eventType: row.event_type as DecisionAuditEvent["eventType"],
    actorId: row.actor_id,
    occurredAt: toIsoString(row.occurred_at),
    details: parseJson(
      row.details,
      "audit event details"
    ),
  };
}

export class PostgreSQLDecisionLedgerRepository
  implements DecisionLedgerRepository
{
  constructor(private readonly client: PostgreSQLClient) {}

  async create(
    record: DecisionRecord
  ): Promise<DecisionRecord> {
    const result = await this.client.query<DecisionDatabaseRow>(
      `
      INSERT INTO decision_records (
        id,
        title,
        description,
        category,
        priority,
        status,
        requested_by,
        requested_at,
        evidence,
        risks,
        recommendation,
        authorization,
        assigned_to,
        due_at,
        created_at,
        updated_at
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8,
        $9::jsonb, $10::jsonb, $11::jsonb,
        $12::jsonb, $13, $14, $15, $16
      )
      RETURNING *
      `,
      [
        record.id,
        record.title,
        record.description,
        record.category,
        record.priority,
        record.status,
        record.requestedBy,
        record.requestedAt,
        JSON.stringify(record.evidence),
        JSON.stringify(record.risks),
        record.recommendation
          ? JSON.stringify(record.recommendation)
          : null,
        JSON.stringify(record.authorization),
        record.assignedTo ?? null,
        record.dueAt ?? null,
        record.createdAt,
        record.updatedAt,
      ]
    );

    if (!result.rows[0]) {
      throw new Error("Decision record creation returned no record.");
    }

    return mapDecisionRow(result.rows[0]);
  }

  async findById(
    id: string
  ): Promise<DecisionRecord | undefined> {
    const result = await this.client.query<DecisionDatabaseRow>(
      `
      SELECT *
      FROM decision_records
      WHERE id = $1
      LIMIT 1
      `,
      [id]
    );

    return result.rows[0]
      ? mapDecisionRow(result.rows[0])
      : undefined;
  }

  async update(
    record: DecisionRecord
  ): Promise<DecisionRecord> {
    const result = await this.client.query<DecisionDatabaseRow>(
      `
      UPDATE decision_records
      SET
        title = $2,
        description = $3,
        category = $4,
        priority = $5,
        status = $6,
        evidence = $7::jsonb,
        risks = $8::jsonb,
        recommendation = $9::jsonb,
        authorization = $10::jsonb,
        assigned_to = $11,
        due_at = $12,
        updated_at = $13
      WHERE id = $1
      RETURNING *
      `,
      [
        record.id,
        record.title,
        record.description,
        record.category,
        record.priority,
        record.status,
        JSON.stringify(record.evidence),
        JSON.stringify(record.risks),
        record.recommendation
          ? JSON.stringify(record.recommendation)
          : null,
        JSON.stringify(record.authorization),
        record.assignedTo ?? null,
        record.dueAt ?? null,
        record.updatedAt,
      ]
    );

    if (!result.rows[0]) {
      throw new Error(
        `Decision record not found for update: ${record.id}`
      );
    }

    return mapDecisionRow(result.rows[0]);
  }

  async list(
    filter: DecisionLedgerFilter = {}
  ): Promise<DecisionLedgerPage> {
    const conditions: string[] = [];
    const parameters: unknown[] = [];

    const addCondition = (column: string, value: unknown) => {
      parameters.push(value);
      conditions.push(`${column} = $${parameters.length}`);
    };

    if (filter.status) {
      addCondition("status", filter.status);
    }

    if (filter.priority) {
      addCondition("priority", filter.priority);
    }

    if (filter.requestedBy) {
      addCondition("requested_by", filter.requestedBy);
    }

    if (filter.assignedTo) {
      addCondition("assigned_to", filter.assignedTo);
    }

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const countResult = await this.client.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM decision_records
      ${whereClause}
      `,
      parameters
    );

    const total = Number(countResult.rows[0]?.count ?? 0);

    const limit = Math.min(
      500,
      Math.max(1, Math.floor(filter.limit ?? 50))
    );

    const offset = Math.max(
      0,
      Math.floor(filter.offset ?? 0)
    );

    const pageParameters = [
      ...parameters,
      limit,
      offset,
    ];

    const result = await this.client.query<DecisionDatabaseRow>(
      `
      SELECT *
      FROM decision_records
      ${whereClause}
      ORDER BY updated_at DESC, id ASC
      LIMIT $${parameters.length + 1}
      OFFSET $${parameters.length + 2}
      `,
      pageParameters
    );

    return {
      records: result.rows.map(mapDecisionRow),
      total,
      limit,
      offset,
    };
  }

  async appendAuditEvent(
    event: DecisionAuditEvent
  ): Promise<void> {
    await this.client.query(
      `
      INSERT INTO decision_audit_events (
        id,
        decision_id,
        event_type,
        actor_id,
        occurred_at,
        details
      )
      VALUES ($1, $2, $3, $4, $5, $6::jsonb)
      `,
      [
        event.id,
        event.decisionId,
        event.eventType,
        event.actorId,
        event.occurredAt,
        JSON.stringify(event.details),
      ]
    );
  }

  async getAuditEvents(
    decisionId: string
  ): Promise<DecisionAuditEvent[]> {
    const result = await this.client.query<AuditDatabaseRow>(
      `
      SELECT *
      FROM decision_audit_events
      WHERE decision_id = $1
      ORDER BY occurred_at ASC, id ASC
      `,
      [decisionId]
    );

    return result.rows.map(mapAuditRow);
  }

  async count(): Promise<number> {
    const result = await this.client.query<{ count: string }>(
      `
      SELECT COUNT(*)::text AS count
      FROM decision_records
      `
    );

    return Number(result.rows[0]?.count ?? 0);
  }
}
