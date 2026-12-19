
import { createHash, randomUUID } from "node:crypto";

export type AuditCategory =
  | "GOVERNANCE"
  | "EXECUTIVE"
  | "OPERATIONS"
  | "APPROVAL"
  | "FINANCE"
  | "SECURITY"
  | "COMPLIANCE"
  | "INTEGRATION"
  | "SYSTEM";

export type AuditSeverity =
  | "INFO"
  | "NOTICE"
  | "WARNING"
  | "HIGH"
  | "CRITICAL";

export interface AuditActor {
  actorId: string;
  actorType: "HUMAN" | "SYSTEM" | "SERVICE";
  role?: string;
}

export interface AuditEventInput {
  category: AuditCategory;
  severity: AuditSeverity;
  action: string;
  description: string;
  actor: AuditActor;
  resourceType: string;
  resourceId: string;
  authorizationReference?: string;
  correlationId?: string;
  metadata?: Record<string, string | number | boolean | null>;
}

export interface AuditRecord {
  id: string;
  sequence: number;
  category: AuditCategory;
  severity: AuditSeverity;
  action: string;
  description: string;
  actor: AuditActor;
  resourceType: string;
  resourceId: string;
  authorizationReference?: string;
  correlationId?: string;
  metadata: Record<string, string | number | boolean | null>;
  timestamp: string;
  previousHash: string;
  recordHash: string;
}

export interface AuditQuery {
  category?: AuditCategory;
  severity?: AuditSeverity;
  actorId?: string;
  resourceId?: string;
  correlationId?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export interface AuditIntegrityResult {
  valid: boolean;
  checkedRecords: number;
  invalidRecordIds: string[];
  errors: string[];
  checkedAt: string;
}

const GENESIS_HASH = "BEAST3_AUDIT_GENESIS";

export class AuditEngine {
  private readonly records: AuditRecord[] = [];

  private lastHash = GENESIS_HASH;

  record(input: AuditEventInput): AuditRecord {
    this.validateInput(input);

    const timestamp = new Date().toISOString();
    const sequence = this.records.length + 1;

    const eventData = {
      id: randomUUID(),
      sequence,
      category: input.category,
      severity: input.severity,
      action: input.action,
      description: input.description,
      actor: { ...input.actor },
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      authorizationReference: input.authorizationReference,
      correlationId: input.correlationId,
      metadata: { ...(input.metadata ?? {}) },
      timestamp,
      previousHash: this.lastHash
    };

    const recordHash = this.hashRecord(eventData);

    const record: AuditRecord = {
      ...eventData,
      recordHash
    };

    this.records.push(record);
    this.lastHash = recordHash;

    return this.copyRecord(record);
  }

  query(query: AuditQuery = {}): AuditRecord[] {
    const from = query.from ? Date.parse(query.from) : undefined;
    const to = query.to ? Date.parse(query.to) : undefined;

    if (
      (query.from && Number.isNaN(from)) ||
      (query.to && Number.isNaN(to))
    ) {
      throw new Error("Invalid audit query date.");
    }

    if (
      from !== undefined &&
      to !== undefined &&
      from > to
    ) {
      throw new Error("Audit query start date exceeds end date.");
    }

    if (
      query.limit !== undefined &&
      (!Number.isInteger(query.limit) || query.limit < 1)
    ) {
      throw new Error("Audit query limit must be a positive integer.");
    }

    let results = this.records.filter((record) => {
      if (query.category && record.category !== query.category) {
        return false;
      }

      if (query.severity && record.severity !== query.severity) {
        return false;
      }

      if (query.actorId && record.actor.actorId !== query.actorId) {
        return false;
      }

      if (query.resourceId && record.resourceId !== query.resourceId) {
        return false;
      }

      if (
        query.correlationId &&
        record.correlationId !== query.correlationId
      ) {
        return false;
      }

      const timestamp = Date.parse(record.timestamp);

      if (from !== undefined && timestamp < from) {
        return false;
      }

      if (to !== undefined && timestamp > to) {
        return false;
      }

      return true;
    });

    results = results.sort(
      (a, b) => b.sequence - a.sequence
    );

    if (query.limit !== undefined) {
      results = results.slice(0, query.limit);
    }

    return results.map((record) => this.copyRecord(record));
  }

  getById(recordId: string): AuditRecord {
    const record = this.records.find(
      (item) => item.id === recordId
    );

    if (!record) {
      throw new Error(`Audit record not found: ${recordId}`);
    }

    return this.copyRecord(record);
  }

  getBySequence(sequence: number): AuditRecord {
    if (!Number.isInteger(sequence) || sequence < 1) {
      throw new Error("Audit sequence must be a positive integer.");
    }

    const record = this.records[sequence - 1];

    if (!record || record.sequence !== sequence) {
      throw new Error(`Audit sequence not found: ${sequence}`);
    }

    return this.copyRecord(record);
  }

  verifyIntegrity(): AuditIntegrityResult {
    const invalidRecordIds: string[] = [];
    const errors: string[] = [];

    let expectedPreviousHash = GENESIS_HASH;

    for (let index = 0; index < this.records.length; index++) {
      const record = this.records[index];

      if (record.sequence !== index + 1) {
        invalidRecordIds.push(record.id);
        errors.push(`Invalid sequence at record ${record.id}.`);
      }

      if (record.previousHash !== expectedPreviousHash) {
        invalidRecordIds.push(record.id);
        errors.push(`Broken hash-chain link at record ${record.id}.`);
      }

      const { recordHash, ...eventData } = record;
      const expectedHash = this.hashRecord(eventData);

      if (recordHash !== expectedHash) {
        invalidRecordIds.push(record.id);
        errors.push(`Record hash mismatch at record ${record.id}.`);
      }

      expectedPreviousHash = recordHash;
    }

    return {
      valid: errors.length === 0,
      checkedRecords: this.records.length,
      invalidRecordIds: [...new Set(invalidRecordIds)],
      errors,
      checkedAt: new Date().toISOString()
    };
  }

  getStatistics(): {
    totalRecords: number;
    criticalRecords: number;
    highSeverityRecords: number;
    categories: Record<string, number>;
    lastRecordAt?: string;
    currentChainHash: string;
  } {
    const categories: Record<string, number> = {};

    for (const record of this.records) {
      categories[record.category] =
        (categories[record.category] ?? 0) + 1;
    }

    return {
      totalRecords: this.records.length,
      criticalRecords: this.records.filter(
        (record) => record.severity === "CRITICAL"
      ).length,
      highSeverityRecords: this.records.filter(
        (record) => record.severity === "HIGH"
      ).length,
      categories,
      lastRecordAt: this.records.at(-1)?.timestamp,
      currentChainHash: this.lastHash
    };
  }

  exportRecords(): AuditRecord[] {
    return this.records.map((record) => this.copyRecord(record));
  }

  private validateInput(input: AuditEventInput): void {
    if (
      !input.action.trim() ||
      !input.description.trim() ||
      !input.actor.actorId.trim() ||
      !input.resourceType.trim() ||
      !input.resourceId.trim()
    ) {
      throw new Error("Required audit event fields are missing.");
    }

    if (
      !["HUMAN", "SYSTEM", "SERVICE"].includes(input.actor.actorType)
    ) {
      throw new Error("Invalid audit actor type.");
    }

    if (
      input.metadata &&
      Object.keys(input.metadata).length > 50
    ) {
      throw new Error("Audit metadata exceeds the permitted field count.");
    }
  }

  private hashRecord(
    data: Omit<AuditRecord, "recordHash">
  ): string {
    return createHash("sha256")
      .update(this.canonicalize(data))
      .digest("hex");
  }

  private canonicalize(value: unknown): string {
    if (value === null || typeof value !== "object") {
      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value.map((item) => this.canonicalize(item)).join(",")}]`;
    }

    const object = value as Record<string, unknown>;

    return `{${Object.keys(object)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${this.canonicalize(object[key])}`
      )
      .join(",")}}`;
  }

  private copyRecord(record: AuditRecord): AuditRecord {
    return {
      ...record,
      actor: { ...record.actor },
      metadata: { ...record.metadata }
    };
  }
}
