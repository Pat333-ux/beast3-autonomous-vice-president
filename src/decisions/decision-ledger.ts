
import {
  AUTHORIZATION_STATUSES,
  DECISION_PRIORITIES,
  DECISION_STATUSES,
  type DecisionAuditEvent,
  type DecisionEngineSummary,
  type DecisionPriority,
  type DecisionRecord,
  type DecisionStatus,
} from "./decision-types";

import { validateDecisionRecord } from "./decision-validator";

/**
 * Query options for retrieving decision records.
 */
export interface DecisionLedgerQuery {
  status?: DecisionStatus;
  priority?: DecisionPriority;
  assignedTo?: string;
  limit?: number;
}

/**
 * Input used to append an audit event.
 * The ledger supplies the event ID and timestamp.
 */
export type DecisionAuditEventInput = Omit<
  DecisionAuditEvent,
  "id" | "occurredAt"
> & {
  occurredAt?: string;
};

/**
 * Storage contract.
 *
 * A durable database implementation can replace the in-memory
 * implementation without changing the ledger service.
 */
export interface DecisionLedgerStore {
  saveDecision(record: DecisionRecord): void;
  getDecision(id: string): DecisionRecord | undefined;
  listDecisions(query?: DecisionLedgerQuery): DecisionRecord[];
  countDecisions(): number;
  appendAuditEvent(event: DecisionAuditEvent): void;
  getAuditEvents(decisionId: string): DecisionAuditEvent[];
}

/**
 * Development-only storage implementation.
 *
 * Data is lost when the process stops. This implementation does
 * not provide cryptographic integrity or tamper-proof audit history.
 */
export class InMemoryDecisionLedgerStore
  implements DecisionLedgerStore
{
  private readonly decisions = new Map<string, DecisionRecord>();
  private readonly auditEvents = new Map<string, DecisionAuditEvent[]>();

  saveDecision(record: DecisionRecord): void {
    this.decisions.set(record.id, structuredClone(record));
  }

  getDecision(id: string): DecisionRecord | undefined {
    const record = this.decisions.get(id);

    return record ? structuredClone(record) : undefined;
  }

  listDecisions(query: DecisionLedgerQuery = {}): DecisionRecord[] {
    let records = Array.from(this.decisions.values());

    if (query.status) {
      records = records.filter(
        (record) => record.status === query.status
      );
    }

    if (query.priority) {
      records = records.filter(
        (record) => record.priority === query.priority
      );
    }

    if (query.assignedTo) {
      records = records.filter(
        (record) => record.assignedTo === query.assignedTo
      );
    }

    records.sort(
      (a, b) =>
        new Date(b.updatedAt).getTime() -
        new Date(a.updatedAt).getTime()
    );

    if (query.limit !== undefined) {
      const safeLimit = Math.max(0, Math.floor(query.limit));
      records = records.slice(0, safeLimit);
    }

    return structuredClone(records);
  }

  countDecisions(): number {
    return this.decisions.size;
  }

  appendAuditEvent(event: DecisionAuditEvent): void {
    const existing = this.auditEvents.get(event.decisionId) ?? [];

    if (existing.some((item) => item.id === event.id)) {
      throw new Error(`Duplicate audit event ID: ${event.id}`);
    }

    existing.push(structuredClone(event));
    this.auditEvents.set(event.decisionId, existing);
  }

  getAuditEvents(decisionId: string): DecisionAuditEvent[] {
    return structuredClone(
      this.auditEvents.get(decisionId) ?? []
    );
  }
}

/**
 * Options for configuring the decision ledger.
 */
export interface DecisionLedgerOptions {
  store?: DecisionLedgerStore;
  clock?: () => Date;
  createId?: () => string;
}

/**
 * Central decision recordkeeping service.
 */
export class DecisionLedger {
  private readonly store: DecisionLedgerStore;
  private readonly clock: () => Date;
  private readonly createId: () => string;

  constructor(options: DecisionLedgerOptions = {}) {
    this.store =
      options.store ?? new InMemoryDecisionLedgerStore();

    this.clock = options.clock ?? (() => new Date());

    this.createId =
      options.createId ??
      (() => {
        if (
          typeof globalThis.crypto === "undefined" ||
          typeof globalThis.crypto.randomUUID !== "function"
        ) {
          throw new Error(
            "Secure UUID generation is unavailable."
          );
        }

        return globalThis.crypto.randomUUID();
      });
  }

  /**
   * Saves a new decision after validating its structure.
   */
  createDecision(record: DecisionRecord): DecisionRecord {
    const existing = this.store.getDecision(record.id);

    if (existing) {
      throw new Error(
        `Decision already exists: ${record.id}`
      );
    }

    const validation = validateDecisionRecord(record);

    if (!validation.valid) {
      throw new Error(
        `Decision validation failed: ${validation.issues
          .map((issue) => `${issue.field}: ${issue.message}`)
          .join("; ")}`
      );
    }

    this.store.saveDecision(record);

    return this.requireDecision(record.id);
  }

  /**
   * Updates an existing decision while preserving its identity
   * and original creation timestamp.
   */
  updateDecision(
    id: string,
    changes: Partial<DecisionRecord>
  ): DecisionRecord {
    const current = this.requireDecision(id);

    if (changes.id !== undefined && changes.id !== current.id) {
      throw new Error("A decision ID cannot be changed.");
    }

    if (
      changes.createdAt !== undefined &&
      changes.createdAt !== current.createdAt
    ) {
      throw new Error(
        "The original creation timestamp cannot be changed."
      );
    }

    const updated: DecisionRecord = {
      ...current,
      ...changes,
      id: current.id,
      createdAt: current.createdAt,
      updatedAt: this.clock().toISOString(),
    };

    const validation = validateDecisionRecord(updated);

    if (!validation.valid) {
      throw new Error(
        `Decision update validation failed: ${validation.issues
          .map((issue) => `${issue.field}: ${issue.message}`)
          .join("; ")}`
      );
    }

    this.store.saveDecision(updated);

    return this.requireDecision(id);
  }

  /**
   * Retrieves one decision by ID.
   */
  getDecision(id: string): DecisionRecord | undefined {
    return this.store.getDecision(id);
  }

  /**
   * Retrieves decisions using optional filters.
   */
  listDecisions(
    query: DecisionLedgerQuery = {}
  ): DecisionRecord[] {
    return this.store.listDecisions(query);
  }

  /**
   * Adds an audit event for an existing decision.
   */
  recordAuditEvent(
    input: DecisionAuditEventInput
  ): DecisionAuditEvent {
    this.requireDecision(input.decisionId);

    const event: DecisionAuditEvent = {
      ...input,
      id: this.createId(),
      occurredAt:
        input.occurredAt ?? this.clock().toISOString(),
      details: { ...input.details },
    };

    this.store.appendAuditEvent(event);

    return event;
  }

  /**
   * Retrieves the recorded audit events for a decision.
   */
  getAuditHistory(
    decisionId: string
  ): DecisionAuditEvent[] {
    this.requireDecision(decisionId);

    return this.store.getAuditEvents(decisionId);
  }

  /**
   * Produces a current summary of decisions in the ledger.
   */
  getSummary(): DecisionEngineSummary {
    const records = this.store.listDecisions();

    const byStatus = Object.fromEntries(
      DECISION_STATUSES.map((status) => [status, 0])
    ) as Record<DecisionStatus, number>;

    const byPriority = Object.fromEntries(
      DECISION_PRIORITIES.map((priority) => [priority, 0])
    ) as Record<DecisionPriority, number>;

    let pendingAuthorization = 0;
    let evidenceRequired = 0;

    for (const record of records) {
      byStatus[record.status] += 1;
      byPriority[record.priority] += 1;

      if (
        record.authorization.status ===
        AUTHORIZATION_STATUSES.find(
          (status) => status === "pending"
        )
      ) {
        pendingAuthorization += 1;
      }

      if (record.status === "evidence_required") {
        evidenceRequired += 1;
      }
    }

    return {
      totalDecisions: records.length,
      byStatus,
      byPriority,
      pendingAuthorization,
      evidenceRequired,
      generatedAt: this.clock().toISOString(),
    };
  }

  /**
   * Returns the required decision or throws a clear error.
   */
  private requireDecision(id: string): DecisionRecord {
    const record = this.store.getDecision(id);

    if (!record) {
      throw new Error(`Decision not found: ${id}`);
    }

    return record;
  }
}
