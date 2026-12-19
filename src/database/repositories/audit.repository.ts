
import {
  createHash,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

export interface AuditQueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

export interface AuditQueryExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    values?: unknown[]
  ): Promise<AuditQueryResult<T>>;
}

export interface AuditDatabase extends AuditQueryExecutor {
  transaction<T>(
    callback: (executor: AuditQueryExecutor) => Promise<T>
  ): Promise<T>;
}

export type AuditCategory =
  | "GOVERNANCE"
  | "EXECUTIVE"
  | "APPROVAL"
  | "OPERATIONS"
  | "FINANCE"
  | "SECURITY"
  | "COMPLIANCE"
  | "INTEGRATION"
  | "SYSTEM";

export type AuditSeverity =
  | "INFO"
  | "WARNING"
  | "ERROR"
  | "CRITICAL";

export interface CreateAuditEventInput {
  eventType: string;
  category: AuditCategory;
  severity: AuditSeverity;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  outcome: "SUCCESS" | "DENIED" | "FAILED" | "PENDING";
  correlationId?: string;
  policyVersion?: string;
  authorizationReference?: string;
  details?: Record<string, unknown>;
  occurredAt?: Date;
}

export interface AuditEventRecord {
  id: string;
  sequence_number: number;
  event_type: string;
  category: AuditCategory;
  severity: AuditSeverity;
  actor_id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  outcome: string;
  correlation_id: string | null;
  policy_version: string | null;
  authorization_reference: string | null;
  details: Record<string, unknown>;
  occurred_at: Date;
  recorded_at: Date;
  previous_hash: string;
  event_hash: string;
}

export interface AuditSearchFilters {
  category?: AuditCategory;
  severity?: AuditSeverity;
  actorId?: string;
  resourceType?: string;
  resourceId?: string;
  correlationId?: string;
  limit?: number;
  offset?: number;
}

export interface AuditIntegrityReport {
  valid: boolean;
  checkedEvents: number;
  firstSequence: number | null;
  lastSequence: number | null;
  findings: string[];
  verifiedAt: Date;
}

export class AuditRepositoryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_INPUT"
      | "CONFLICT"
      | "INTEGRITY_FAILURE"
      | "DATABASE_ERROR"
  ) {
    super(message);
    this.name = "AuditRepositoryError";
  }
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 250;
const GENESIS_HASH = "0".repeat(64);

const CATEGORIES: AuditCategory[] = [
  "GOVERNANCE",
  "EXECUTIVE",
  "APPROVAL",
  "OPERATIONS",
  "FINANCE",
  "SECURITY",
  "COMPLIANCE",
  "INTEGRATION",
  "SYSTEM"
];

const SEVERITIES: AuditSeverity[] = [
  "INFO",
  "WARNING",
  "ERROR",
  "CRITICAL"
];

function requiredText(value: string, field: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new AuditRepositoryError(
      `${field} is required.`,
      "INVALID_INPUT"
    );
  }

  return normalized;
}

function validatePage(
  value: number | undefined,
  fallback: number,
  maximum: number
): number {
  const selected = value ?? fallback;

  if (
    !Number.isInteger(selected) ||
    selected < 0 ||
    selected > maximum
  ) {
    throw new AuditRepositoryError(
      "Invalid audit pagination value.",
      "INVALID_INPUT"
    );
  }

  return selected;
}

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();

  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

function sha256(value: string): string {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}

function constantTimeHexEqual(left: string, right: string): boolean {
  if (
    !/^[a-f0-9]{64}$/i.test(left) ||
    !/^[a-f0-9]{64}$/i.test(right)
  ) {
    return false;
  }

  return timingSafeEqual(
    Buffer.from(left, "hex"),
    Buffer.from(right, "hex")
  );
}

/**
 * Persistent audit repository.
 *
 * Events are hash-linked in sequence order. The database transaction locks
 * the sequence head before assigning a new sequence number.
 *
 * Hash chaining detects certain forms of record alteration, but it does not
 * prove that an event is truthful or prevent a privileged database owner
 * from rewriting the entire chain. Production deployments should publish
 * signed checkpoints to an independently controlled immutable destination.
 */
export class AuditRepository {
  constructor(private readonly database: AuditDatabase) {}

  async appendEvent(
    input: CreateAuditEventInput
  ): Promise<AuditEventRecord> {
    const eventType = requiredText(input.eventType, "eventType");
    const actorId = requiredText(input.actorId, "actorId");
    const action = requiredText(input.action, "action");
    const resourceType = requiredText(
      input.resourceType,
      "resourceType"
    );

    if (!CATEGORIES.includes(input.category)) {
      throw new AuditRepositoryError(
        "Invalid audit category.",
        "INVALID_INPUT"
      );
    }

    if (!SEVERITIES.includes(input.severity)) {
      throw new AuditRepositoryError(
        "Invalid audit severity.",
        "INVALID_INPUT"
      );
    }

    if (
      !["SUCCESS", "DENIED", "FAILED", "PENDING"].includes(input.outcome)
    ) {
      throw new AuditRepositoryError(
        "Invalid audit outcome.",
        "INVALID_INPUT"
      );
    }

    const occurredAt = input.occurredAt ?? new Date();

    if (!Number.isFinite(occurredAt.getTime())) {
      throw new AuditRepositoryError(
        "Invalid audit event timestamp.",
        "INVALID_INPUT"
      );
    }

    const details = input.details ?? {};

    if (
      !details ||
      typeof details !== "object" ||
      Array.isArray(details)
    ) {
      throw new AuditRepositoryError(
        "Audit details must be a JSON object.",
        "INVALID_INPUT"
      );
    }

    const id = randomUUID();

    try {
      return await this.database.transaction(async (transaction) => {
        /*
         * A single-row sequence-head lock serializes append operations.
         * This assumes audit_chain_head has a singleton row with id = 1.
         */
        const headResult = await transaction.query<{
          last_sequence: number;
          last_hash: string;
        }>(
          `
            SELECT last_sequence, last_hash
            FROM audit_chain_head
            WHERE id = 1
            FOR UPDATE
          `
        );

        const head = headResult.rows[0];

        if (!head) {
          throw new AuditRepositoryError(
            "Audit chain head has not been initialized.",
            "INTEGRITY_FAILURE"
          );
        }

        const sequenceNumber = Number(head.last_sequence) + 1;
        const previousHash = head.last_hash || GENESIS_HASH;

        const hashPayload = {
          id,
          sequenceNumber,
          eventType,
          category: input.category,
          severity: input.severity,
          actorId,
          action,
          resourceType,
          resourceId: input.resourceId ?? null,
          outcome: input.outcome,
          correlationId: input.correlationId ?? null,
          policyVersion: input.policyVersion ?? null,
          authorizationReference: input.authorizationReference ?? null,
          details,
          occurredAt: occurredAt.toISOString(),
          previousHash
        };

        const eventHash = sha256(canonicalize(hashPayload));

        const inserted = await transaction.query<AuditEventRecord>(
          `
            INSERT INTO audit_events (
              id,
              sequence_number,
              event_type,
              category,
              severity,
              actor_id,
              action,
              resource_type,
              resource_id,
              outcome,
              correlation_id,
              policy_version,
              authorization_reference,
              details,
              occurred_at,
              recorded_at,
              previous_hash,
              event_hash
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              $9, $10, $11, $12, $13, $14::jsonb,
              $15, NOW(), $16, $17
            )
            RETURNING *
          `,
          [
            id,
            sequenceNumber,
            eventType,
            input.category,
            input.severity,
            actorId,
            action,
            resourceType,
            input.resourceId ?? null,
            input.outcome,
            input.correlationId ?? null,
            input.policyVersion ?? null,
            input.authorizationReference ?? null,
            JSON.stringify(details),
            occurredAt,
            previousHash,
            eventHash
          ]
        );

        if (!inserted.rows[0]) {
          throw new AuditRepositoryError(
            "Audit event insert returned no record.",
            "DATABASE_ERROR"
          );
        }

        const updatedHead = await transaction.query(
          `
            UPDATE audit_chain_head
            SET last_sequence = $1,
                last_hash = $2,
                updated_at = NOW()
            WHERE id = 1
          `,
          [sequenceNumber, eventHash]
        );

        if (updatedHead.rowCount !== 1) {
          throw new AuditRepositoryError(
            "Audit chain head update failed.",
            "INTEGRITY_FAILURE"
          );
        }

        return inserted.rows[0];
      });
    } catch (error) {
      if (error instanceof AuditRepositoryError) {
        throw error;
      }

      throw new AuditRepositoryError(
        "Unable to append audit event.",
        "DATABASE_ERROR"
      );
    }
  }

  async getEventById(
    eventId: string
  ): Promise<AuditEventRecord | null> {
    const id = requiredText(eventId, "eventId");

    try {
      const result = await this.database.query<AuditEventRecord>(
        `SELECT * FROM audit_events WHERE id = $1 LIMIT 1`,
        [id]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new AuditRepositoryError(
        "Unable to retrieve audit event.",
        "DATABASE_ERROR"
      );
    }
  }

  async listEvents(
    filters: AuditSearchFilters = {}
  ): Promise<AuditEventRecord[]> {
    const limit = validatePage(
      filters.limit,
      DEFAULT_LIMIT,
      MAX_LIMIT
    );
    const offset = validatePage(
      filters.offset,
      0,
      1_000_000
    );

    const values: unknown[] = [];
    const conditions: string[] = [];

    const addFilter = (column: string, value: string | undefined) => {
      if (value !== undefined) {
        values.push(requiredText(value, column));
        conditions.push(`${column} = $${values.length}`);
      }
    };

    if (filters.category) {
      if (!CATEGORIES.includes(filters.category)) {
        throw new AuditRepositoryError(
          "Invalid audit category filter.",
          "INVALID_INPUT"
        );
      }

      addFilter("category", filters.category);
    }

    if (filters.severity) {
      if (!SEVERITIES.includes(filters.severity)) {
        throw new AuditRepositoryError(
          "Invalid audit severity filter.",
          "INVALID_INPUT"
        );
      }

      addFilter("severity", filters.severity);
    }

    addFilter("actor_id", filters.actorId);
    addFilter("resource_type", filters.resourceType);
    addFilter("resource_id", filters.resourceId);
    addFilter("correlation_id", filters.correlationId);

    values.push(limit);
    const limitParameter = values.length;

    values.push(offset);
    const offsetParameter = values.length;

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    try {
      const result = await this.database.query<AuditEventRecord>(
        `
          SELECT *
          FROM audit_events
          ${whereClause}
          ORDER BY sequence_number DESC
          LIMIT $${limitParameter}
          OFFSET $${offsetParameter}
        `,
        values
      );

      return result.rows;
    } catch {
      throw new AuditRepositoryError(
        "Unable to search audit events.",
        "DATABASE_ERROR"
      );
    }
  }

  /**
   * Verifies the hash links and event payload hashes.
   *
   * This method checks the selected stored chain. For full-chain verification,
   * call it without a range restriction after the complete audit history has
   * been retained.
   */
  async verifyIntegrity(): Promise<AuditIntegrityReport> {
    const findings: string[] = [];
    let checkedEvents = 0;
    let firstSequence: number | null = null;
    let lastSequence: number | null = null;

    try {
      const result = await this.database.query<AuditEventRecord>(
        `
          SELECT *
          FROM audit_events
          ORDER BY sequence_number ASC
        `
      );

      let expectedPreviousHash = GENESIS_HASH;
      let expectedSequence = 1;

      for (const event of result.rows) {
        checkedEvents++;

        if (firstSequence === null) {
          firstSequence = Number(event.sequence_number);
        }

        lastSequence = Number(event.sequence_number);

        if (Number(event.sequence_number) !== expectedSequence) {
          findings.push(
            `Sequence gap or reorder detected at event ${event.id}.`
          );
        }

        if (event.previous_hash !== expectedPreviousHash) {
          findings.push(
            `Previous-hash mismatch at event ${event.id}.`
          );
        }

        const hashPayload = {
          id: event.id,
          sequenceNumber: Number(event.sequence_number),
          eventType: event.event_type,
          category: event.category,
          severity: event.severity,
          actorId: event.actor_id,
          action: event.action,
          resourceType: event.resource_type,
          resourceId: event.resource_id,
          outcome: event.outcome,
          correlationId: event.correlation_id,
          policyVersion: event.policy_version,
          authorizationReference: event.authorization_reference,
          details: event.details,
          occurredAt: new Date(event.occurred_at).toISOString(),
          previousHash: event.previous_hash
        };

        const calculatedHash = sha256(canonicalize(hashPayload));

        if (!constantTimeHexEqual(calculatedHash, event.event_hash)) {
          findings.push(
            `Event hash mismatch at event ${event.id}.`
          );
        }

        expectedPreviousHash = event.event_hash;
        expectedSequence++;
      }

      const headResult = await this.database.query<{
        last_sequence: number;
        last_hash: string;
      }>(
        `
          SELECT last_sequence, last_hash
          FROM audit_chain_head
          WHERE id = 1
        `
      );

      const head = headResult.rows[0];

      if (!head) {
        findings.push("Audit chain head record is missing.");
      } else {
        if (Number(head.last_sequence) !== checkedEvents) {
          findings.push(
            "Audit chain head sequence does not match event count."
          );
        }

        if (head.last_hash !== expectedPreviousHash) {
          findings.push(
            "Audit chain head hash does not match the final event."
          );
        }
      }

      return {
        valid: findings.length === 0,
        checkedEvents,
        firstSequence,
        lastSequence,
        findings,
        verifiedAt: new Date()
      };
    } catch {
      throw new AuditRepositoryError(
        "Unable to verify audit integrity.",
        "DATABASE_ERROR"
      );
    }
  }

  async getLatestSequence(): Promise<number> {
    try {
      const result = await this.database.query<{
        last_sequence: number;
      }>(
        `
          SELECT last_sequence
          FROM audit_chain_head
          WHERE id = 1
        `
      );

      if (!result.rows[0]) {
        throw new AuditRepositoryError(
          "Audit chain head is missing.",
          "INTEGRITY_FAILURE"
        );
      }

      return Number(result.rows[0].last_sequence);
    } catch (error) {
      if (error instanceof AuditRepositoryError) {
        throw error;
      }

      throw new AuditRepositoryError(
        "Unable to retrieve audit sequence.",
        "DATABASE_ERROR"
      );
    }
  }
}
