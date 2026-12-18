import { createHash, randomUUID } from "node:crypto";

export type AuthorityLevel =
  | "EXECUTIVE_GOVERNING_OFFICER"
  | "AUTONOMOUS_VICE_PRESIDENT"
  | "DEPARTMENT_DIRECTOR"
  | "AUTHORIZED_OPERATOR"
  | "SYSTEM_SERVICE";

export type AuthorityStatus =
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED"
  | "EXPIRED";

export interface AuthorityRecord {
  authorityId: string;
  identityId: string;
  displayName: string;
  role: AuthorityLevel;
  status: AuthorityStatus;
  permissions: string[];
  delegationId?: string;
  validFrom: string;
  validUntil?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorityAuditEvent {
  eventId: string;
  authorityId: string;
  action: string;
  outcome: "ALLOWED" | "DENIED";
  reason: string;
  timestamp: string;
  previousHash: string;
  eventHash: string;
}

export interface AuthorityRegistration {
  identityId: string;
  displayName: string;
  role: AuthorityLevel;
  permissions: string[];
  delegationId?: string;
  validFrom?: string;
  validUntil?: string;
}

export interface AuthorityCheck {
  identityId: string;
  permission: string;
  delegationId?: string;
}

export interface AuthorityDecision {
  allowed: boolean;
  reason: string;
  authorityId?: string;
}

export class AuthorityRegistry {
  private readonly records = new Map<string, AuthorityRecord>();
  private readonly auditEvents: AuthorityAuditEvent[] = [];

  private lastAuditHash = "GENESIS";

  register(input: AuthorityRegistration): AuthorityRecord {
    if (!input.identityId.trim()) {
      throw new Error("Identity ID is required.");
    }

    if (!input.displayName.trim()) {
      throw new Error("Display name is required.");
    }

    if (this.findByIdentity(input.identityId)) {
      throw new Error("An authority record already exists for this identity.");
    }

    const validFrom = input.validFrom ?? new Date().toISOString();
    const validUntil = input.validUntil;

    const start = Date.parse(validFrom);

    if (!Number.isFinite(start)) {
      throw new Error("Invalid authority start date.");
    }

    if (validUntil) {
      const end = Date.parse(validUntil);

      if (!Number.isFinite(end) || end <= start) {
        throw new Error("Authority expiration must follow its start date.");
      }
    }

    const record: AuthorityRecord = {
      authorityId: randomUUID(),
      identityId: input.identityId,
      displayName: input.displayName,
      role: input.role,
      status: "ACTIVE",
      permissions: [...new Set(input.permissions)],
      delegationId: input.delegationId,
      validFrom,
      validUntil,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    this.records.set(record.authorityId, record);

    this.recordEvent(
      record.authorityId,
      "AUTHORITY_REGISTERED",
      "ALLOWED",
      "Authority record created."
    );

    return this.cloneRecord(record);
  }

  check(input: AuthorityCheck): AuthorityDecision {
    const record = this.findByIdentity(input.identityId);

    if (!record) {
      return this.deny(
        "UNKNOWN_IDENTITY",
        "No authority record exists for this identity."
      );
    }

    if (record.status !== "ACTIVE") {
      return this.deny(
        "AUTHORITY_NOT_ACTIVE",
        "Authority is not active."
      );
    }

    const now = Date.now();
    const start = Date.parse(record.validFrom);

    if (now < start) {
      return this.deny(
        "AUTHORITY_NOT_YET_VALID",
        "Authority validity period has not started."
      );
    }

    if (record.validUntil && now >= Date.parse(record.validUntil)) {
      record.status = "EXPIRED";
      record.updatedAt = new Date().toISOString();

      this.recordEvent(
        record.authorityId,
        "AUTHORITY_EXPIRED",
        "DENIED",
        "Authority validity period expired."
      );

      return this.deny(
        "AUTHORITY_EXPIRED",
        "Authority validity period has expired."
      );
    }

    if (!record.permissions.includes(input.permission)) {
      this.recordEvent(
        record.authorityId,
        "PERMISSION_DENIED",
        "DENIED",
        `Permission not granted: ${input.permission}`
      );

      return {
        allowed: false,
        reason: "REQUIRED_PERMISSION_NOT_GRANTED",
        authorityId: record.authorityId
      };
    }

    if (
      record.role !== "EXECUTIVE_GOVERNING_OFFICER" &&
      record.role !== "SYSTEM_SERVICE"
    ) {
      if (
        !input.delegationId ||
        input.delegationId !== record.delegationId
      ) {
        this.recordEvent(
          record.authorityId,
          "DELEGATION_DENIED",
          "DENIED",
          "A matching delegation was not provided."
        );

        return {
          allowed: false,
          reason: "VERIFIED_DELEGATION_REQUIRED",
          authorityId: record.authorityId
        };
      }
    }

    this.recordEvent(
      record.authorityId,
      "PERMISSION_GRANTED",
      "ALLOWED",
      `Permission granted: ${input.permission}`
    );

    return {
      allowed: true,
      reason: "AUTHORITY_VERIFIED",
      authorityId: record.authorityId
    };
  }

  suspend(authorityId: string, reason: string): void {
    const record = this.requireRecord(authorityId);

    if (record.status === "REVOKED") {
      throw new Error("Revoked authority cannot be suspended.");
    }

    record.status = "SUSPENDED";
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      authorityId,
      "AUTHORITY_SUSPENDED",
      "ALLOWED",
      reason
    );
  }

  revoke(authorityId: string, reason: string): void {
    const record = this.requireRecord(authorityId);

    record.status = "REVOKED";
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      authorityId,
      "AUTHORITY_REVOKED",
      "ALLOWED",
      reason
    );
  }

  get(authorityId: string): AuthorityRecord | undefined {
    const record = this.records.get(authorityId);

    return record ? this.cloneRecord(record) : undefined;
  }

  list(): AuthorityRecord[] {
    return Array.from(this.records.values()).map((record) =>
      this.cloneRecord(record)
    );
  }

  getAuditEvents(): AuthorityAuditEvent[] {
    return this.auditEvents.map((event) => ({ ...event }));
  }

  verifyAuditChain(): boolean {
    let previousHash = "GENESIS";

    for (const event of this.auditEvents) {
      if (event.previousHash !== previousHash) {
        return false;
      }

      const expectedHash = this.hashEvent({
        eventId: event.eventId,
        authorityId: event.authorityId,
        action: event.action,
        outcome: event.outcome,
        reason: event.reason,
        timestamp: event.timestamp,
        previousHash: event.previousHash
      });

      if (expectedHash !== event.eventHash) {
        return false;
      }

      previousHash = event.eventHash;
    }

    return previousHash === this.lastAuditHash;
  }

  private findByIdentity(identityId: string): AuthorityRecord | undefined {
    return Array.from(this.records.values()).find(
      (record) => record.identityId === identityId
    );
  }

  private requireRecord(authorityId: string): AuthorityRecord {
    const record = this.records.get(authorityId);

    if (!record) {
      throw new Error("Authority record not found.");
    }

    return record;
  }

  private deny(reason: string, message: string): AuthorityDecision {
    return {
      allowed: false,
      reason: `${reason}: ${message}`
    };
  }

  private recordEvent(
    authorityId: string,
    action: string,
    outcome: "ALLOWED" | "DENIED",
    reason: string
  ): void {
    const eventWithoutHash = {
      eventId: randomUUID(),
      authorityId,
      action,
      outcome,
      reason,
      timestamp: new Date().toISOString(),
      previousHash: this.lastAuditHash
    };

    const eventHash = this.hashEvent(eventWithoutHash);

    const event: AuthorityAuditEvent = {
      ...eventWithoutHash,
      eventHash
    };

    this.auditEvents.push(event);
    this.lastAuditHash = eventHash;
  }

  private hashEvent(
    event: Omit<AuthorityAuditEvent, "eventHash">
  ): string {
    return createHash("sha256")
      .update(JSON.stringify(event))
      .digest("hex");
  }

  private cloneRecord(record: AuthorityRecord): AuthorityRecord {
    return {
      ...record,
      permissions: [...record.permissions]
    };
  }
}
