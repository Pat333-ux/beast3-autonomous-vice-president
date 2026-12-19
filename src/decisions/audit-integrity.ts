
/**
 * BEAST System 3.0
 * Audit Integrity Service
 *
 * Phase 7: Integration, Verification, and Production Hardening
 *
 * Creates and verifies a SHA-256 hash chain for decision audit events.
 *
 * SECURITY NOTE:
 * A hash chain is tamper-evident, not automatically tamper-proof.
 * Protect stored hashes, restrict database permissions, and retain
 * independently protected checkpoints outside the application database.
 */

import { createHash, timingSafeEqual } from "node:crypto";

import type { DecisionAuditEvent } from "./decision-types";

export interface IntegrityRecord {
  event: DecisionAuditEvent;
  sequence: number;
  previousHash: string;
  eventHash: string;
}

export interface IntegrityCheckpoint {
  sequence: number;
  eventHash: string;
  createdAt: string;
  signature?: string;
}

export interface IntegrityVerificationResult {
  valid: boolean;
  checkedEvents: number;
  failedSequence?: number;
  failureReason?: string;
  finalHash?: string;
}

export interface AuditIntegrityOptions {
  genesisHash?: string;
  clock?: () => Date;
}

const DEFAULT_GENESIS_HASH = "BEAST3-AUDIT-GENESIS-V1";

function stableSerialize(value: unknown): string {
  if (
    value === null ||
    typeof value !== "object"
  ) {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(stableSerialize).join(",")}]`;
  }

  const objectValue = value as Record<string, unknown>;

  const keys = Object.keys(objectValue).sort();

  return `{${keys
    .map(
      (key) =>
        `${JSON.stringify(key)}:${stableSerialize(objectValue[key])}`,
    )
    .join(",")}}`;
}

function sha256(value: string): string {
  return createHash("sha256")
    .update(value, "utf8")
    .digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  if (
    !/^[a-f0-9]{64}$/i.test(left) ||
    !/^[a-f0-9]{64}$/i.test(right)
  ) {
    return false;
  }

  const leftBuffer = Buffer.from(left, "hex");
  const rightBuffer = Buffer.from(right, "hex");

  return timingSafeEqual(leftBuffer, rightBuffer);
}

function canonicalEvent(event: DecisionAuditEvent): string {
  return stableSerialize({
    id: event.id,
    decisionId: event.decisionId,
    eventType: event.eventType,
    actorId: event.actorId,
    occurredAt: event.occurredAt,
    details: event.details,
  });
}

export class AuditIntegrityService {
  private readonly genesisHash: string;
  private readonly clock: () => Date;

  constructor(options: AuditIntegrityOptions = {}) {
    this.genesisHash =
      options.genesisHash ?? DEFAULT_GENESIS_HASH;

    this.clock = options.clock ?? (() => new Date());
  }

  createRecord(
    event: DecisionAuditEvent,
    sequence: number,
    previousHash: string,
  ): IntegrityRecord {
    if (!Number.isSafeInteger(sequence) || sequence < 1) {
      throw new Error("Audit sequence must be a positive integer.");
    }

    if (!previousHash || previousHash.trim().length === 0) {
      throw new Error("Previous audit hash is required.");
    }

    const eventHash = this.calculateEventHash(
      event,
      sequence,
      previousHash,
    );

    return {
      event,
      sequence,
      previousHash,
      eventHash,
    };
  }

  calculateEventHash(
    event: DecisionAuditEvent,
    sequence: number,
    previousHash: string,
  ): string {
    const payload = stableSerialize({
      version: 1,
      sequence,
      previousHash,
      event: JSON.parse(canonicalEvent(event)),
    });

    return sha256(payload);
  }

  verifyChain(
    records: IntegrityRecord[],
  ): IntegrityVerificationResult {
    let expectedPreviousHash = this.genesisHash;
    let expectedSequence = 1;

    for (const record of records) {
      if (record.sequence !== expectedSequence) {
        return {
          valid: false,
          checkedEvents: expectedSequence - 1,
          failedSequence: record.sequence,
          failureReason: "Audit sequence is missing or out of order.",
        };
      }

      if (record.previousHash !== expectedPreviousHash) {
        return {
          valid: false,
          checkedEvents: expectedSequence - 1,
          failedSequence: record.sequence,
          failureReason: "Previous hash does not match the chain.",
        };
      }

      const calculatedHash = this.calculateEventHash(
        record.event,
        record.sequence,
        record.previousHash,
      );

      if (!safeEqualHex(record.eventHash, calculatedHash)) {
        return {
          valid: false,
          checkedEvents: expectedSequence - 1,
          failedSequence: record.sequence,
          failureReason: "Audit event hash verification failed.",
        };
      }

      expectedPreviousHash = record.eventHash;
      expectedSequence += 1;
    }

    return {
      valid: true,
      checkedEvents: records.length,
      finalHash: expectedPreviousHash,
    };
  }

  createCheckpoint(
    sequence: number,
    eventHash: string,
  ): IntegrityCheckpoint {
    if (!Number.isSafeInteger(sequence) || sequence < 0) {
      throw new Error("Checkpoint sequence must be zero or greater.");
    }

    if (
      sequence > 0 &&
      !/^[a-f0-9]{64}$/i.test(eventHash)
    ) {
      throw new Error("Checkpoint event hash is invalid.");
    }

    return {
      sequence,
      eventHash,
      createdAt: this.clock().toISOString(),
    };
  }

  verifyCheckpoint(
    checkpoint: IntegrityCheckpoint,
    records: IntegrityRecord[],
  ): boolean {
    if (
      !Number.isSafeInteger(checkpoint.sequence) ||
      checkpoint.sequence < 0
    ) {
      return false;
    }

    if (checkpoint.sequence === 0) {
      return (
        records.length === 0 &&
        checkpoint.eventHash === this.genesisHash
      );
    }

    const record = records.find(
      (item) => item.sequence === checkpoint.sequence,
    );

    if (!record) {
      return false;
    }

    return safeEqualHex(record.eventHash, checkpoint.eventHash);
  }

  getGenesisHash(): string {
    return this.genesisHash;
  }
}
