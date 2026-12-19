
import { createHash, randomUUID } from "node:crypto";

export type DataCategory =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "PERSONAL"
  | "HEALTH"
  | "FINANCIAL"
  | "GOVERNANCE"
  | "AUDIT";

export type RetentionAction =
  | "RETAIN"
  | "ARCHIVE"
  | "REVIEW"
  | "DELETE";

export interface RetentionPolicy {
  id: string;
  category: DataCategory;
  retentionDays: number;
  archiveAfterDays?: number;
  deletionRequiresHumanApproval: boolean;
  enabled: boolean;
  legalHoldProtected: boolean;
}

export interface RetentionRecord {
  id: string;
  resourceReference: string;
  category: DataCategory;
  createdAt: string;
  lastReviewedAt?: string;
  archivedAt?: string;
  deletedAt?: string;
  legalHoldIds: string[];
  status: "ACTIVE" | "ARCHIVED" | "DELETION_PENDING" | "DELETED";
}

export interface LegalHold {
  id: string;
  reference: string;
  reason: string;
  issuedBy: string;
  issuedAt: string;
  expiresAt?: string;
  active: boolean;
}

export interface RetentionDecision {
  recordId: string;
  action: RetentionAction;
  reason: string;
  evaluatedAt: string;
  policyId: string;
  requiresHumanApproval: boolean;
  decisionHash: string;
}

export interface RetentionAuthorization {
  actorId: string;
  authorizationReference: string;
  cryptographicallyVerified: boolean;
  humanApprovalVerified: boolean;
}

export interface RetentionEvent {
  id: string;
  recordId: string;
  action: string;
  actorId: string;
  timestamp: string;
  eventHash: string;
}

export class DataRetentionManager {
  private readonly policies = new Map<string, RetentionPolicy>();
  private readonly records = new Map<string, RetentionRecord>();
  private readonly legalHolds = new Map<string, LegalHold>();
  private readonly events: RetentionEvent[] = [];

  constructor() {
    this.registerDefaultPolicies();
  }

  private registerDefaultPolicies(): void {
    const defaults: RetentionPolicy[] = [
      {
        id: "RET-PUBLIC-001",
        category: "PUBLIC",
        retentionDays: 365,
        archiveAfterDays: 90,
        deletionRequiresHumanApproval: false,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-INTERNAL-001",
        category: "INTERNAL",
        retentionDays: 730,
        archiveAfterDays: 180,
        deletionRequiresHumanApproval: false,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-CONFIDENTIAL-001",
        category: "CONFIDENTIAL",
        retentionDays: 1825,
        archiveAfterDays: 365,
        deletionRequiresHumanApproval: true,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-PERSONAL-001",
        category: "PERSONAL",
        retentionDays: 365,
        archiveAfterDays: 90,
        deletionRequiresHumanApproval: true,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-HEALTH-001",
        category: "HEALTH",
        retentionDays: 2190,
        archiveAfterDays: 365,
        deletionRequiresHumanApproval: true,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-FINANCIAL-001",
        category: "FINANCIAL",
        retentionDays: 2555,
        archiveAfterDays: 730,
        deletionRequiresHumanApproval: true,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-GOVERNANCE-001",
        category: "GOVERNANCE",
        retentionDays: 3650,
        archiveAfterDays: 1095,
        deletionRequiresHumanApproval: true,
        enabled: true,
        legalHoldProtected: true
      },
      {
        id: "RET-AUDIT-001",
        category: "AUDIT",
        retentionDays: 2555,
        archiveAfterDays: 730,
        deletionRequiresHumanApproval: true,
        enabled: true,
        legalHoldProtected: true
      }
    ];

    for (const policy of defaults) {
      this.policies.set(policy.category, policy);
    }
  }

  registerPolicy(policy: RetentionPolicy): void {
    if (
      !policy.id ||
      !Number.isInteger(policy.retentionDays) ||
      policy.retentionDays < 1 ||
      (policy.archiveAfterDays !== undefined &&
        (!Number.isInteger(policy.archiveAfterDays) ||
          policy.archiveAfterDays < 1 ||
          policy.archiveAfterDays >= policy.retentionDays))
    ) {
      throw new Error("Invalid retention policy.");
    }

    this.policies.set(policy.category, { ...policy });
  }

  registerRecord(input: {
    resourceReference: string;
    category: DataCategory;
    createdAt?: string;
  }): RetentionRecord {
    if (!input.resourceReference.trim()) {
      throw new Error("Resource reference is required.");
    }

    const policy = this.policies.get(input.category);

    if (!policy || !policy.enabled) {
      throw new Error("No active retention policy exists.");
    }

    const createdAt = input.createdAt ?? new Date().toISOString();

    if (Number.isNaN(Date.parse(createdAt))) {
      throw new Error("Invalid record creation date.");
    }

    const record: RetentionRecord = {
      id: randomUUID(),
      resourceReference: input.resourceReference,
      category: input.category,
      createdAt,
      legalHoldIds: [],
      status: "ACTIVE"
    };

    this.records.set(record.id, record);
    this.recordEvent(record.id, "RECORD_REGISTERED", "SYSTEM");

    return { ...record, legalHoldIds: [] };
  }

  createLegalHold(input: {
    reference: string;
    reason: string;
    issuedBy: string;
    expiresAt?: string;
    authorization: RetentionAuthorization;
  }): LegalHold {
    this.requireAuthorization(input.authorization);

    if (
      !input.reference.trim() ||
      !input.reason.trim() ||
      !input.issuedBy.trim()
    ) {
      throw new Error("Legal hold details are incomplete.");
    }

    if (
      input.expiresAt &&
      (Number.isNaN(Date.parse(input.expiresAt)) ||
        Date.parse(input.expiresAt) <= Date.now())
    ) {
      throw new Error("Legal hold expiration must be in the future.");
    }

    const hold: LegalHold = {
      id: randomUUID(),
      reference: input.reference,
      reason: input.reason,
      issuedBy: input.issuedBy,
      issuedAt: new Date().toISOString(),
      expiresAt: input.expiresAt,
      active: true
    };

    this.legalHolds.set(hold.id, hold);
    this.recordEvent("LEGAL-HOLD", "LEGAL_HOLD_CREATED", input.issuedBy);

    return { ...hold };
  }

  attachLegalHold(
    recordId: string,
    holdId: string,
    authorization: RetentionAuthorization
  ): RetentionRecord {
    this.requireAuthorization(authorization);

    const record = this.requireRecord(recordId);
    const hold = this.requireHold(holdId);

    if (!hold.active) {
      throw new Error("Cannot attach an inactive legal hold.");
    }

    if (!record.legalHoldIds.includes(holdId)) {
      record.legalHoldIds.push(holdId);
    }

    this.recordEvent(recordId, "LEGAL_HOLD_ATTACHED", authorization.actorId);

    return { ...record, legalHoldIds: [...record.legalHoldIds] };
  }

  releaseLegalHold(
    holdId: string,
    authorization: RetentionAuthorization
  ): LegalHold {
    this.requireAuthorization(authorization);

    const hold = this.requireHold(holdId);

    hold.active = false;

    for (const record of this.records.values()) {
      if (record.legalHoldIds.includes(holdId)) {
        record.legalHoldIds = record.legalHoldIds.filter(
          (id) => id !== holdId
        );
        this.recordEvent(
          record.id,
          "LEGAL_HOLD_RELEASED",
          authorization.actorId
        );
      }
    }

    this.recordEvent("LEGAL-HOLD", "LEGAL_HOLD_RELEASED", authorization.actorId);

    return { ...hold };
  }

  evaluate(recordId: string, now = new Date()): RetentionDecision {
    const record = this.requireRecord(recordId);
    const policy = this.policies.get(record.category);

    if (!policy || !policy.enabled) {
      throw new Error("Retention policy unavailable.");
    }

    const activeHolds = record.legalHoldIds
      .map((id) => this.legalHolds.get(id))
      .filter(
        (hold): hold is LegalHold =>
          Boolean(
            hold &&
            hold.active &&
            (!hold.expiresAt || Date.parse(hold.expiresAt) > now.getTime())
          )
      );

    let action: RetentionAction = "RETAIN";
    let reason = "Record remains within its retention period.";
    let requiresHumanApproval = false;

    const ageDays = Math.floor(
      (now.getTime() - Date.parse(record.createdAt)) / 86_400_000
    );

    if (ageDays < 0) {
      throw new Error("Record creation date is in the future.");
    }

    if (activeHolds.length > 0 && policy.legalHoldProtected) {
      action = "RETAIN";
      reason = "Active legal hold prevents archival or deletion.";
    } else if (ageDays >= policy.retentionDays) {
      action = "DELETE";
      reason = "Configured retention period has elapsed.";
      requiresHumanApproval = policy.deletionRequiresHumanApproval;
    } else if (
      policy.archiveAfterDays !== undefined &&
      ageDays >= policy.archiveAfterDays &&
      record.status === "ACTIVE"
    ) {
      action = "ARCHIVE";
      reason = "Record has reached its configured archival age.";
    }

    const evaluatedAt = now.toISOString();
    const decisionData = {
      recordId,
      action,
      reason,
      evaluatedAt,
      policyId: policy.id,
      requiresHumanApproval
    };

    return {
      ...decisionData,
      decisionHash: createHash("sha256")
        .update(JSON.stringify(decisionData))
        .digest("hex")
    };
  }

  applyDecision(
    decision: RetentionDecision,
    authorization: RetentionAuthorization
  ): RetentionRecord {
    this.requireAuthorization(authorization);

    const record = this.requireRecord(decision.recordId);
    const currentDecision = this.evaluate(record.id);

    if (currentDecision.decisionHash !== decision.decisionHash) {
      throw new Error("Retention decision is stale or has been altered.");
    }

    if (decision.action === "RETAIN") {
      this.recordEvent(record.id, "RETENTION_CONFIRMED", authorization.actorId);
      return { ...record, legalHoldIds: [...record.legalHoldIds] };
    }

    if (decision.action === "ARCHIVE") {
      if (record.status !== "ACTIVE") {
        throw new Error("Only active records can be archived.");
      }

      record.status = "ARCHIVED";
      record.archivedAt = new Date().toISOString();
      this.recordEvent(record.id, "RECORD_ARCHIVED", authorization.actorId);

      return { ...record, legalHoldIds: [...record.legalHoldIds] };
    }

    if (decision.action === "DELETE") {
      if (decision.requiresHumanApproval &&
        !authorization.humanApprovalVerified) {
        throw new Error("Human approval is required for deletion.");
      }

      if (record.legalHoldIds.length > 0) {
        throw new Error("Records under legal hold cannot be deleted.");
      }

      record.status = "DELETION_PENDING";
      this.recordEvent(
        record.id,
        "DELETION_APPROVED_PENDING_EXECUTION",
        authorization.actorId
      );

      return { ...record, legalHoldIds: [...record.legalHoldIds] };
    }

    throw new Error("Unsupported retention action.");
  }

  confirmDeletion(
    recordId: string,
    authorization: RetentionAuthorization
  ): RetentionRecord {
    this.requireAuthorization(authorization);

    const record = this.requireRecord(recordId);

    if (record.status !== "DELETION_PENDING") {
      throw new Error("Record is not approved for deletion.");
    }

    if (record.legalHoldIds.length > 0) {
      throw new Error("Legal hold prevents deletion.");
    }

    record.status = "DELETED";
    record.deletedAt = new Date().toISOString();

    this.recordEvent(recordId, "RECORD_DELETION_CONFIRMED", authorization.actorId);

    // This records the lifecycle state only. It does not erase external files,
    // backups, database replicas, or third-party copies.
    return { ...record, legalHoldIds: [...record.legalHoldIds] };
  }

  getRecord(recordId: string): RetentionRecord {
    const record = this.requireRecord(recordId);
    return { ...record, legalHoldIds: [...record.legalHoldIds] };
  }

  getEvents(recordId?: string): RetentionEvent[] {
    return this.events
      .filter((event) => !recordId || event.recordId === recordId)
      .map((event) => ({ ...event }));
  }

  private requireAuthorization(
    authorization: RetentionAuthorization
  ): void {
    if (
      !authorization.actorId?.trim() ||
      !authorization.authorizationReference?.trim() ||
      !authorization.cryptographicallyVerified
    ) {
      throw new Error("Verified authorization is required.");
    }
  }

  private requireRecord(recordId: string): RetentionRecord {
    const record = this.records.get(recordId);

    if (!record) {
      throw new Error(`Retention record not found: ${recordId}`);
    }

    return record;
  }

  private requireHold(holdId: string): LegalHold {
    const hold = this.legalHolds.get(holdId);

    if (!hold) {
      throw new Error(`Legal hold not found: ${holdId}`);
    }

    return hold;
  }

  private recordEvent(
    recordId: string,
    action: string,
    actorId: string
  ): void {
    const eventData = {
      id: randomUUID(),
      recordId,
      action,
      actorId,
      timestamp: new Date().toISOString()
    };

    this.events.push({
      ...eventData,
      eventHash: createHash("sha256")
        .update(JSON.stringify(eventData))
        .digest("hex")
    });
  }
}
