
import { createHash, randomUUID } from "node:crypto";

export type ReplayRecordStatus =
  | "REGISTERED"
  | "CONSUMED"
  | "EXPIRED";

export interface ReplayRequest {
  requestId: string;
  actorId: string;
  keyId: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}

export interface ReplayRecord {
  recordId: string;
  requestHash: string;
  requestId: string;
  actorId: string;
  keyId: string;
  nonceHash: string;
  issuedAt: string;
  expiresAt: string;
  registeredAt: string;
  consumedAt?: string;
  status: ReplayRecordStatus;
}

export interface ReplayValidationResult {
  accepted: boolean;
  reason:
    | "ACCEPTED"
    | "INVALID_REQUEST"
    | "INVALID_TIMESTAMP"
    | "REQUEST_EXPIRED"
    | "REQUEST_NOT_YET_VALID"
    | "REQUEST_ALREADY_REGISTERED"
    | "NONCE_ALREADY_USED"
    | "REQUEST_NOT_FOUND"
    | "REQUEST_ALREADY_CONSUMED";
  requestId: string;
}

export interface ReplayProtectionOptions {
  maximumClockSkewMs?: number;
  maximumRequestLifetimeMs?: number;
  maximumRecords?: number;
}

export class ReplayProtection {
  private readonly records = new Map<
    string,
    ReplayRecord
  >();

  private readonly nonceIndex = new Set<string>();

  private readonly maximumClockSkewMs: number;
  private readonly maximumRequestLifetimeMs: number;
  private readonly maximumRecords: number;

  constructor(options: ReplayProtectionOptions = {}) {
    this.maximumClockSkewMs =
      options.maximumClockSkewMs ?? 60_000;

    this.maximumRequestLifetimeMs =
      options.maximumRequestLifetimeMs ?? 300_000;

    this.maximumRecords =
      options.maximumRecords ?? 100_000;

    if (
      this.maximumClockSkewMs < 0 ||
      this.maximumRequestLifetimeMs <= 0 ||
      this.maximumRecords < 1
    ) {
      throw new Error(
        "Replay protection configuration is invalid."
      );
    }
  }

  registerRequest(
    request: ReplayRequest
  ): ReplayValidationResult {
    const invalid = (
      reason: ReplayValidationResult["reason"]
    ): ReplayValidationResult => ({
      accepted: false,
      reason,
      requestId: request.requestId ?? ""
    });

    if (
      !request.requestId?.trim() ||
      !request.actorId?.trim() ||
      !request.keyId?.trim() ||
      !request.nonce?.trim() ||
      !request.issuedAt?.trim() ||
      !request.expiresAt?.trim()
    ) {
      return invalid("INVALID_REQUEST");
    }

    const issuedAt = Date.parse(request.issuedAt);
    const expiresAt = Date.parse(request.expiresAt);

    if (
      Number.isNaN(issuedAt) ||
      Number.isNaN(expiresAt)
    ) {
      return invalid("INVALID_TIMESTAMP");
    }

    const now = Date.now();

    if (issuedAt > now + this.maximumClockSkewMs) {
      return invalid("REQUEST_NOT_YET_VALID");
    }

    if (expiresAt <= now) {
      return invalid("REQUEST_EXPIRED");
    }

    if (
      expiresAt <= issuedAt ||
      expiresAt - issuedAt >
        this.maximumRequestLifetimeMs
    ) {
      return invalid("INVALID_TIMESTAMP");
    }

    this.expireOldRecords(now);

    if (this.records.has(request.requestId)) {
      return invalid("REQUEST_ALREADY_REGISTERED");
    }

    const nonceHash = this.hash(
      `${request.actorId}:${request.keyId}:${request.nonce}`
    );

    if (this.nonceIndex.has(nonceHash)) {
      return invalid("NONCE_ALREADY_USED");
    }

    if (this.records.size >= this.maximumRecords) {
      throw new Error(
        "Replay record capacity reached. Persistent cleanup is required."
      );
    }

    const requestHash = this.hash(
      JSON.stringify({
        requestId: request.requestId,
        actorId: request.actorId,
        keyId: request.keyId,
        nonce: request.nonce,
        issuedAt: request.issuedAt,
        expiresAt: request.expiresAt
      })
    );

    const record: ReplayRecord = {
      recordId: randomUUID(),
      requestHash,
      requestId: request.requestId,
      actorId: request.actorId,
      keyId: request.keyId,
      nonceHash,
      issuedAt: request.issuedAt,
      expiresAt: request.expiresAt,
      registeredAt: new Date().toISOString(),
      status: "REGISTERED"
    };

    this.records.set(request.requestId, record);
    this.nonceIndex.add(nonceHash);

    return {
      accepted: true,
      reason: "ACCEPTED",
      requestId: request.requestId
    };
  }

  consumeRequest(
    requestId: string,
    expectedRequestHash: string
  ): ReplayValidationResult {
    const record = this.records.get(requestId);

    if (!record) {
      return {
        accepted: false,
        reason: "REQUEST_NOT_FOUND",
        requestId
      };
    }

    if (record.status === "CONSUMED") {
      return {
        accepted: false,
        reason: "REQUEST_ALREADY_CONSUMED",
        requestId
      };
    }

    if (record.status === "EXPIRED") {
      return {
        accepted: false,
        reason: "REQUEST_EXPIRED",
        requestId
      };
    }

    if (
      !this.constantTimeEqual(
        record.requestHash,
        expectedRequestHash
      )
    ) {
      return {
        accepted: false,
        reason: "INVALID_REQUEST",
        requestId
      };
    }

    if (Date.now() >= Date.parse(record.expiresAt)) {
      record.status = "EXPIRED";

      return {
        accepted: false,
        reason: "REQUEST_EXPIRED",
        requestId
      };
    }

    record.status = "CONSUMED";
    record.consumedAt = new Date().toISOString();

    return {
      accepted: true,
      reason: "ACCEPTED",
      requestId
    };
  }

  getRecord(
    requestId: string
  ): ReplayRecord | undefined {
    const record = this.records.get(requestId);

    return record
      ? structuredClone(record)
      : undefined;
  }

  cleanupExpired(): number {
    return this.expireOldRecords(Date.now());
  }

  private expireOldRecords(now: number): number {
    let expired = 0;

    for (const record of this.records.values()) {
      if (
        record.status === "REGISTERED" &&
        now >= Date.parse(record.expiresAt)
      ) {
        record.status = "EXPIRED";
        expired++;
      }
    }

    // Nonces remain reserved for the lifetime of this
    // in-memory registry. Production storage must retain
    // them for the full replay-protection retention window.
    return expired;
  }

  private hash(value: string): string {
    return createHash("sha256")
      .update(value, "utf8")
      .digest("hex");
  }

  private constantTimeEqual(
    left: string,
    right: string
  ): boolean {
    if (
      !/^[a-f0-9]{64}$/i.test(left) ||
      !/^[a-f0-9]{64}$/i.test(right)
    ) {
      return false;
    }

    const a = Buffer.from(left, "hex");
    const b = Buffer.from(right, "hex");

    return (
      a.length === b.length &&
      a.equals(b)
    );
  }
}
