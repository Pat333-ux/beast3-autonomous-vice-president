
import { createHash, randomUUID } from "node:crypto";

export type ExecutionStatus =
  | "REQUESTED"
  | "AUTHORIZED"
  | "REJECTED"
  | "STARTED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type ExecutionRisk = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export interface ExecutionRecordInput {
  actorId: string;
  operation: string;
  resource: string;
  risk: ExecutionRisk;
  authorizationReference?: string;
  approvalReference?: string;
  policyReference?: string;
  requestId: string;
  outcome?: string;
  details?: Record<string, unknown>;
}

export interface ExecutionRecord {
  id: string;
  actorId: string;
  operation: string;
  resource: string;
  risk: ExecutionRisk;
  status: ExecutionStatus;
  authorizationReference?: string;
  approvalReference?: string;
  policyReference?: string;
  requestId: string;
  outcome?: string;
  details: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  previousHash: string;
  recordHash: string;
}

export interface ExecutionRecorderOptions {
  maximumRecords?: number;
  allowSensitiveDetails?: boolean;
}

const GENESIS_HASH = "0".repeat(64);

const VALID_TRANSITIONS: Record<
  ExecutionStatus,
  ExecutionStatus[]
> = {
  REQUESTED: ["AUTHORIZED", "REJECTED", "CANCELLED"],
  AUTHORIZED: ["STARTED", "CANCELLED", "REJECTED"],
  STARTED: ["COMPLETED", "FAILED", "CANCELLED"],
  REJECTED: [],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: []
};

export class ExecutionRecorder {
  private records: ExecutionRecord[] = [];
  private readonly maximumRecords: number;
  private readonly allowSensitiveDetails: boolean;

  constructor(options: ExecutionRecorderOptions = {}) {
    this.maximumRecords = options.maximumRecords ?? 10000;
    this.allowSensitiveDetails =
      options.allowSensitiveDetails ?? false;

    if (
      !Number.isInteger(this.maximumRecords) ||
      this.maximumRecords < 1
    ) {
      throw new Error("Invalid maximum record count.");
    }
  }

  recordRequest(input: ExecutionRecordInput): ExecutionRecord {
    this.validateInput(input);

    if (this.records.some(
      record => record.requestId === input.requestId
    )) {
      throw new Error("Duplicate execution request ID.");
    }

    const now = new Date().toISOString();

    return this.append({
      id: randomUUID(),
      actorId: input.actorId,
      operation: input.operation,
      resource: input.resource,
      risk: input.risk,
      status: "REQUESTED",
      authorizationReference: input.authorizationReference,
      approvalReference: input.approvalReference,
      policyReference: input.policyReference,
      requestId: input.requestId,
      outcome: input.outcome,
      details: this.sanitizeDetails(input.details),
      createdAt: now,
      updatedAt: now
    });
  }

  transition(
    executionId: string,
    nextStatus: ExecutionStatus,
    outcome?: string
  ): ExecutionRecord {
    const current = this.getById(executionId);

    if (!current) {
      throw new Error("Execution record not found.");
    }

    if (!VALID_TRANSITIONS[current.status].includes(nextStatus)) {
      throw new Error(
        `Invalid execution transition: ${current.status} -> ${nextStatus}`
      );
    }

    const updated: ExecutionRecord = {
      ...current,
      status: nextStatus,
      outcome: outcome ?? current.outcome,
      updatedAt: new Date().toISOString(),
      previousHash: current.recordHash,
      recordHash: ""
    };

    return this.append(updated);
  }

  getById(executionId: string): ExecutionRecord | undefined {
    const record = [...this.records]
      .reverse()
      .find(item => item.id === executionId);

    return record ? { ...record, details: { ...record.details } } : undefined;
  }

  getByRequestId(requestId: string): ExecutionRecord | undefined {
    const record = [...this.records]
      .reverse()
      .find(item => item.requestId === requestId);

    return record ? { ...record, details: { ...record.details } } : undefined;
  }

  getHistory(executionId: string): ExecutionRecord[] {
    return this.records
      .filter(record => record.id === executionId)
      .map(record => ({
        ...record,
        details: { ...record.details }
      }));
  }

  list(options: {
    status?: ExecutionStatus;
    risk?: ExecutionRisk;
    actorId?: string;
    limit?: number;
  } = {}): ExecutionRecord[] {
    const limit = options.limit ?? 100;

    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("Invalid result limit.");
    }

    return this.records
      .filter(record =>
        (!options.status || record.status === options.status) &&
        (!options.risk || record.risk === options.risk) &&
        (!options.actorId || record.actorId === options.actorId)
      )
      .slice(-limit)
      .map(record => ({
        ...record,
        details: { ...record.details }
      }));
  }

  verifyIntegrity(): {
    valid: boolean;
    checkedRecords: number;
    failedRecordId?: string;
  } {
    let previousHash = GENESIS_HASH;

    for (const record of this.records) {
      if (record.previousHash !== previousHash) {
        return {
          valid: false,
          checkedRecords: this.records.indexOf(record),
          failedRecordId: record.id
        };
      }

      const expectedHash = this.calculateHash(record);

      if (expectedHash !== record.recordHash) {
        return {
          valid: false,
          checkedRecords: this.records.indexOf(record),
          failedRecordId: record.id
        };
      }

      previousHash = record.recordHash;
    }

    return {
      valid: true,
      checkedRecords: this.records.length
    };
  }

  exportRecords(): ExecutionRecord[] {
    return this.records.map(record => ({
      ...record,
      details: { ...record.details }
    }));
  }

  private append(
    input: Omit<
      ExecutionRecord,
      "previousHash" | "recordHash"
    > & Partial<Pick<ExecutionRecord, "previousHash" | "recordHash">>
  ): ExecutionRecord {
    if (this.records.length >= this.maximumRecords) {
      throw new Error(
        "Execution record capacity reached. Archive records before continuing."
      );
    }

    const previousHash =
      this.records.length > 0
        ? this.records[this.records.length - 1].recordHash
        : GENESIS_HASH;

    const record: ExecutionRecord = {
      ...input,
      previousHash,
      recordHash: ""
    };

    record.recordHash = this.calculateHash(record);
    this.records.push(record);

    return {
      ...record,
      details: { ...record.details }
    };
  }

  private calculateHash(record: ExecutionRecord): string {
    const canonicalRecord = {
      id: record.id,
      actorId: record.actorId,
      operation: record.operation,
      resource: record.resource,
      risk: record.risk,
      status: record.status,
      authorizationReference: record.authorizationReference ?? null,
      approvalReference: record.approvalReference ?? null,
      policyReference: record.policyReference ?? null,
      requestId: record.requestId,
      outcome: record.outcome ?? null,
      details: record.details,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      previousHash: record.previousHash
    };

    return createHash("sha256")
      .update(JSON.stringify(canonicalRecord))
      .digest("hex");
  }

  private validateInput(input: ExecutionRecordInput): void {
    const required = [
      input.actorId,
      input.operation,
      input.resource,
      input.requestId
    ];

    if (required.some(value =>
      typeof value !== "string" || value.trim().length === 0
    )) {
      throw new Error("Execution record is missing required fields.");
    }

    if (!["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(input.risk)) {
      throw new Error("Invalid execution risk classification.");
    }

    if (
      input.details !== undefined &&
      (
        typeof input.details !== "object" ||
        input.details === null ||
        Array.isArray(input.details)
      )
    ) {
      throw new Error("Execution details must be an object.");
    }
  }

  private sanitizeDetails(
    details?: Record<string, unknown>
  ): Record<string, unknown> {
    if (!details) return {};

    if (this.allowSensitiveDetails) {
      return { ...details };
    }

    const blockedKeys = [
      "password",
      "token",
      "secret",
      "privatekey",
      "authorization",
      "ssn",
      "socialsecuritynumber",
      "medicalrecord",
      "diagnosis",
      "dateofbirth"
    ];

    const sanitized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(details)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");

      if (blockedKeys.some(blocked => normalized.includes(blocked))) {
        sanitized[key] = "[REDACTED]";
      } else if (
        value === null ||
        ["string", "number", "boolean"].includes(typeof value)
      ) {
        sanitized[key] = value;
      } else {
        sanitized[key] = "[OMITTED]";
      }
    }

    return sanitized;
  }
}
