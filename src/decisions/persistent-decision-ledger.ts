
/**
 * BEAST System 3.0
 * Persistent Decision Ledger
 *
 * Phase 7: Integration, Verification, and Production Hardening
 *
 * Connects decision lifecycle operations to the PostgreSQL-backed
 * DecisionLedgerRepository.
 *
 * Important:
 * - This module does not independently authorize approvals.
 * - Authorization must be verified by the authority verification
 *   service before an approval is recorded.
 * - Audit events must be retained according to approved policy.
 */

import type {
  DecisionAuditEvent,
  DecisionRecord,
  DecisionStatus,
} from "./decision-types";

import type {
  DecisionLedgerFilter,
  DecisionLedgerPage,
  DecisionLedgerRepository,
} from "./decision-ledger-repository";

export interface PersistentLedgerResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface DecisionUpdateRequest {
  decisionId: string;
  expectedUpdatedAt: string;
  changes: Partial<
    Pick<
      DecisionRecord,
      | "title"
      | "description"
      | "priority"
      | "status"
      | "evidence"
      | "risks"
      | "recommendation"
      | "authorization"
      | "assignedTo"
      | "dueAt"
    >
  >;
  actorId: string;
  reason: string;
}

export interface AuditEventRequest {
  decisionId: string;
  eventType: DecisionAuditEvent["eventType"];
  actorId: string;
  details: DecisionAuditEvent["details"];
}

export interface PersistentDecisionLedgerOptions {
  repository: DecisionLedgerRepository;
  clock?: () => Date;
  idGenerator?: () => string;
}

const ALLOWED_TRANSITIONS: Record<
  DecisionStatus,
  readonly DecisionStatus[]
> = {
  received: ["under_review", "closed"],
  under_review: [
    "evidence_required",
    "recommendation_ready",
    "returned",
    "closed",
  ],
  evidence_required: [
    "under_review",
    "returned",
    "closed",
  ],
  recommendation_ready: [
    "awaiting_authorization",
    "under_review",
    "returned",
    "closed",
  ],
  awaiting_authorization: [
    "approved",
    "rejected",
    "returned",
    "closed",
  ],
  approved: ["closed"],
  rejected: ["closed"],
  returned: ["under_review", "closed"],
  closed: [],
};

function isNonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

export class PersistentDecisionLedger {
  private readonly repository: DecisionLedgerRepository;
  private readonly clock: () => Date;
  private readonly idGenerator: () => string;

  constructor(options: PersistentDecisionLedgerOptions) {
    this.repository = options.repository;
    this.clock = options.clock ?? (() => new Date());
    this.idGenerator =
      options.idGenerator ??
      (() => crypto.randomUUID());
  }

  async create(
    record: DecisionRecord,
    actorId: string,
  ): Promise<PersistentLedgerResult<DecisionRecord>> {
    if (!isNonEmpty(actorId)) {
      return {
        success: false,
        error: "A valid actor identity is required.",
      };
    }

    try {
      const existing = await this.repository.findById(record.id);

      if (existing) {
        return {
          success: false,
          error: "A decision with this identifier already exists.",
        };
      }

      const now = this.clock().toISOString();

      const normalizedRecord: DecisionRecord = {
        ...record,
        createdAt: now,
        updatedAt: now,
      };

      const saved = await this.repository.create(normalizedRecord);

      await this.appendAudit({
        decisionId: saved.id,
        eventType: "decision_created",
        actorId,
        details: {
          initialStatus: saved.status,
          category: saved.category,
          priority: saved.priority,
        },
      });

      return {
        success: true,
        data: saved,
      };
    } catch {
      return {
        success: false,
        error: "Decision creation failed.",
      };
    }
  }

  async getById(
    decisionId: string,
  ): Promise<PersistentLedgerResult<DecisionRecord>> {
    if (!isNonEmpty(decisionId)) {
      return {
        success: false,
        error: "A decision identifier is required.",
      };
    }

    try {
      const record = await this.repository.findById(decisionId);

      if (!record) {
        return {
          success: false,
          error: "Decision not found.",
        };
      }

      return {
        success: true,
        data: record,
      };
    } catch {
      return {
        success: false,
        error: "Decision retrieval failed.",
      };
    }
  }

  async list(
    filter: DecisionLedgerFilter = {},
  ): Promise<PersistentLedgerResult<DecisionLedgerPage>> {
    try {
      const page = await this.repository.list(filter);

      return {
        success: true,
        data: page,
      };
    } catch {
      return {
        success: false,
        error: "Decision listing failed.",
      };
    }
  }

  async update(
    request: DecisionUpdateRequest,
  ): Promise<PersistentLedgerResult<DecisionRecord>> {
    if (
      !isNonEmpty(request.decisionId) ||
      !isNonEmpty(request.actorId) ||
      !isNonEmpty(request.reason)
    ) {
      return {
        success: false,
        error: "Decision, actor, and update reason are required.",
      };
    }

    try {
      const current = await this.repository.findById(
        request.decisionId,
      );

      if (!current) {
        return {
          success: false,
          error: "Decision not found.",
        };
      }

      if (current.updatedAt !== request.expectedUpdatedAt) {
        return {
          success: false,
          error: "Decision was changed by another operation. Reload before retrying.",
        };
      }

      const nextStatus = request.changes.status ?? current.status;

      if (
        nextStatus !== current.status &&
        !ALLOWED_TRANSITIONS[current.status].includes(nextStatus)
      ) {
        return {
          success: false,
          error: `Invalid decision transition: ${current.status} to ${nextStatus}.`,
        };
      }

      const updated: DecisionRecord = {
        ...current,
        ...request.changes,
        id: current.id,
        requestedBy: current.requestedBy,
        requestedAt: current.requestedAt,
        createdAt: current.createdAt,
        updatedAt: this.clock().toISOString(),
      };

      await this.repository.update(updated);

      await this.appendAudit({
        decisionId: current.id,
        eventType: "decision_updated",
        actorId: request.actorId,
        details: {
          reason: request.reason,
          previousStatus: current.status,
          newStatus: updated.status,
        },
      });

      return {
        success: true,
        data: updated,
      };
    } catch {
      return {
        success: false,
        error: "Decision update failed.",
      };
    }
  }

  async getAuditHistory(
    decisionId: string,
  ): Promise<PersistentLedgerResult<DecisionAuditEvent[]>> {
    if (!isNonEmpty(decisionId)) {
      return {
        success: false,
        error: "A decision identifier is required.",
      };
    }

    try {
      const record = await this.repository.findById(decisionId);

      if (!record) {
        return {
          success: false,
          error: "Decision not found.",
        };
      }

      const events = await this.repository.getAuditEvents(decisionId);

      return {
        success: true,
        data: events,
      };
    } catch {
      return {
        success: false,
        error: "Audit history retrieval failed.",
      };
    }
  }

  async count(): Promise<PersistentLedgerResult<number>> {
    try {
      const total = await this.repository.count();

      return {
        success: true,
        data: total,
      };
    } catch {
      return {
        success: false,
        error: "Decision count unavailable.",
      };
    }
  }

  private async appendAudit(
    request: AuditEventRequest,
  ): Promise<void> {
    const event: DecisionAuditEvent = {
      id: this.idGenerator(),
      decisionId: request.decisionId,
      eventType: request.eventType,
      actorId: request.actorId,
      occurredAt: this.clock().toISOString(),
      details: request.details,
    };

    await this.repository.appendAuditEvent(event);
  }
}
