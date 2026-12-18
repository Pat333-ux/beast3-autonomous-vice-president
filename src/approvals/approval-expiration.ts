
export type ApprovalExpirationStatus =
  | "ACTIVE"
  | "EXPIRED"
  | "REVOKED"
  | "CONSUMED";

export interface ApprovalExpirationRecord {
  approvalId: string;
  requestId: string;
  approvedBy: string;
  issuedAt: string;
  expiresAt: string;
  status: ApprovalExpirationStatus;
  revokedAt?: string;
  revocationReason?: string;
  consumedAt?: string;
}

export interface ExpirationEvent {
  approvalId: string;
  event:
    | "APPROVAL_REGISTERED"
    | "APPROVAL_EXPIRED"
    | "APPROVAL_REVOKED"
    | "APPROVAL_CONSUMED";
  timestamp: string;
  actorId: string;
  details: string;
}

export interface ExpirationPolicy {
  defaultValidityMinutes: number;
  maximumValidityMinutes: number;
  minimumValidityMinutes: number;
}

const DEFAULT_POLICY: ExpirationPolicy = {
  defaultValidityMinutes: 60,
  maximumValidityMinutes: 1440,
  minimumValidityMinutes: 1
};

export class ApprovalExpiration {
  private readonly records = new Map<
    string,
    ApprovalExpirationRecord
  >();

  private readonly events: ExpirationEvent[] = [];

  private readonly policy: ExpirationPolicy;

  constructor(
    policy: Partial<ExpirationPolicy> = {}
  ) {
    this.policy = {
      ...DEFAULT_POLICY,
      ...policy
    };

    if (
      !Number.isFinite(this.policy.minimumValidityMinutes) ||
      !Number.isFinite(this.policy.maximumValidityMinutes) ||
      !Number.isFinite(this.policy.defaultValidityMinutes) ||
      this.policy.minimumValidityMinutes <= 0 ||
      this.policy.maximumValidityMinutes <
        this.policy.minimumValidityMinutes ||
      this.policy.defaultValidityMinutes <
        this.policy.minimumValidityMinutes ||
      this.policy.defaultValidityMinutes >
        this.policy.maximumValidityMinutes
    ) {
      throw new Error("Invalid approval expiration policy.");
    }
  }

  register(
    input: {
      approvalId: string;
      requestId: string;
      approvedBy: string;
      issuedAt?: string;
      validityMinutes?: number;
    }
  ): ApprovalExpirationRecord {
    if (
      !input.approvalId.trim() ||
      !input.requestId.trim() ||
      !input.approvedBy.trim()
    ) {
      throw new Error(
        "Approval ID, request ID and approver are required."
      );
    }

    if (this.records.has(input.approvalId)) {
      throw new Error(
        "Approval expiration record already exists."
      );
    }

    const issuedAt = input.issuedAt
      ? Date.parse(input.issuedAt)
      : Date.now();

    if (!Number.isFinite(issuedAt)) {
      throw new Error("Invalid approval issue timestamp.");
    }

    const validityMinutes =
      input.validityMinutes ??
      this.policy.defaultValidityMinutes;

    if (
      !Number.isFinite(validityMinutes) ||
      validityMinutes < this.policy.minimumValidityMinutes ||
      validityMinutes > this.policy.maximumValidityMinutes
    ) {
      throw new Error(
        "Approval validity is outside permitted limits."
      );
    }

    const expiresAt =
      issuedAt + validityMinutes * 60_000;

    if (expiresAt <= Date.now()) {
      throw new Error(
        "Cannot register an approval that is already expired."
      );
    }

    const record: ApprovalExpirationRecord = {
      approvalId: input.approvalId,
      requestId: input.requestId,
      approvedBy: input.approvedBy,
      issuedAt: new Date(issuedAt).toISOString(),
      expiresAt: new Date(expiresAt).toISOString(),
      status: "ACTIVE"
    };

    this.records.set(input.approvalId, record);

    this.recordEvent(
      record.approvalId,
      "APPROVAL_REGISTERED",
      input.approvedBy,
      `Approval expires at ${record.expiresAt}`
    );

    return { ...record };
  }

  check(
    approvalId: string,
    now: Date = new Date()
  ): ApprovalExpirationRecord | undefined {
    const record = this.records.get(approvalId);

    if (!record) {
      return undefined;
    }

    if (
      record.status === "ACTIVE" &&
      Date.parse(record.expiresAt) <= now.getTime()
    ) {
      record.status = "EXPIRED";

      this.recordEvent(
        approvalId,
        "APPROVAL_EXPIRED",
        "SYSTEM",
        "Approval validity period ended."
      );
    }

    return { ...record };
  }

  isValid(
    approvalId: string,
    now: Date = new Date()
  ): boolean {
    const record = this.check(approvalId, now);

    return record?.status === "ACTIVE";
  }

  revoke(
    approvalId: string,
    actorId: string,
    reason: string
  ): ApprovalExpirationRecord {
    const record = this.records.get(approvalId);

    if (!record) {
      throw new Error("Approval record not found.");
    }

    if (!actorId.trim() || !reason.trim()) {
      throw new Error(
        "Revoking actor and reason are required."
      );
    }

    if (record.status !== "ACTIVE") {
      throw new Error(
        "Only active approvals can be revoked."
      );
    }

    record.status = "REVOKED";
    record.revokedAt = new Date().toISOString();
    record.revocationReason = reason;

    this.recordEvent(
      approvalId,
      "APPROVAL_REVOKED",
      actorId,
      reason
    );

    return { ...record };
  }

  consume(
    approvalId: string,
    actorId: string,
    now: Date = new Date()
  ): ApprovalExpirationRecord {
    const record = this.check(approvalId, now);

    if (!record) {
      throw new Error("Approval record not found.");
    }

    if (!actorId.trim()) {
      throw new Error("Consuming actor is required.");
    }

    if (record.status !== "ACTIVE") {
      throw new Error(
        `Approval cannot be consumed: ${record.status}.`
      );
    }

    record.status = "CONSUMED";
    record.consumedAt = now.toISOString();

    this.recordEvent(
      approvalId,
      "APPROVAL_CONSUMED",
      actorId,
      "Approval marked as consumed."
    );

    return { ...record };
  }

  get(
    approvalId: string
  ): ApprovalExpirationRecord | undefined {
    const record = this.records.get(approvalId);

    return record ? { ...record } : undefined;
  }

  listExpired(
    now: Date = new Date()
  ): ApprovalExpirationRecord[] {
    for (const approvalId of this.records.keys()) {
      this.check(approvalId, now);
    }

    return [...this.records.values()]
      .filter(record => record.status === "EXPIRED")
      .map(record => ({ ...record }));
  }

  getEvents(): ExpirationEvent[] {
    return this.events.map(event => ({ ...event }));
  }

  private recordEvent(
    approvalId: string,
    event: ExpirationEvent["event"],
    actorId: string,
    details: string
  ): void {
    this.events.push({
      approvalId,
      event,
      timestamp: new Date().toISOString(),
      actorId,
      details
    });
  }
}
