import { createHash, randomUUID } from "node:crypto";

export type DelegationStatus =
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED"
  | "EXPIRED";

export type DelegatedAuthority =
  | "ROUTINE_ADMINISTRATION"
  | "OPERATIONAL_COORDINATION"
  | "PROGRAM_MONITORING"
  | "REPORT_GENERATION"
  | "TECHNICAL_MONITORING"
  | "INCIDENT_ESCALATION";

export interface DelegationRecord {
  delegationId: string;
  issuingIdentity: string;
  receivingIdentity: string;
  receivingRole: string;
  authorities: DelegatedAuthority[];
  restrictions: string[];
  status: DelegationStatus;
  issuedAt: string;
  validFrom: string;
  validUntil: string;
  reason: string;
  approvalReference: string;
  recordHash: string;
}

export interface CreateDelegationInput {
  issuingIdentity: string;
  receivingIdentity: string;
  receivingRole: string;
  authorities: DelegatedAuthority[];
  restrictions: string[];
  validFrom: string;
  validUntil: string;
  reason: string;
  approvalReference: string;
  humanApprovalVerified: boolean;
}

export interface DelegationCheck {
  delegationId: string;
  receivingIdentity: string;
  authority: DelegatedAuthority;
  requestedAt?: string;
}

export interface DelegationDecision {
  allowed: boolean;
  delegationId?: string;
  reason: string;
}

export class ExecutiveDelegationRegistry {
  private readonly delegations = new Map<string, DelegationRecord>();

  create(input: CreateDelegationInput): DelegationRecord {
    this.validateInput(input);

    if (!input.humanApprovalVerified) {
      throw new Error(
        "Verified human approval is required to issue delegation."
      );
    }

    const validFrom = Date.parse(input.validFrom);
    const validUntil = Date.parse(input.validUntil);

    if (
      !Number.isFinite(validFrom) ||
      !Number.isFinite(validUntil) ||
      validUntil <= validFrom
    ) {
      throw new Error("Delegation validity period is invalid.");
    }

    const delegationId = randomUUID();

    const recordWithoutHash = {
      delegationId,
      issuingIdentity: input.issuingIdentity,
      receivingIdentity: input.receivingIdentity,
      receivingRole: input.receivingRole,
      authorities: [...new Set(input.authorities)],
      restrictions: [...new Set(input.restrictions)],
      status: "ACTIVE" as DelegationStatus,
      issuedAt: new Date().toISOString(),
      validFrom: input.validFrom,
      validUntil: input.validUntil,
      reason: input.reason,
      approvalReference: input.approvalReference
    };

    const record: DelegationRecord = {
      ...recordWithoutHash,
      recordHash: this.hashRecord(recordWithoutHash)
    };

    this.delegations.set(delegationId, record);

    return this.clone(record);
  }

  verify(input: DelegationCheck): DelegationDecision {
    const record = this.delegations.get(input.delegationId);

    if (!record) {
      return {
        allowed: false,
        reason: "DELEGATION_NOT_FOUND"
      };
    }

    if (record.recordHash !== this.hashRecord({
      delegationId: record.delegationId,
      issuingIdentity: record.issuingIdentity,
      receivingIdentity: record.receivingIdentity,
      receivingRole: record.receivingRole,
      authorities: record.authorities,
      restrictions: record.restrictions,
      status: record.status,
      issuedAt: record.issuedAt,
      validFrom: record.validFrom,
      validUntil: record.validUntil,
      reason: record.reason,
      approvalReference: record.approvalReference
    })) {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "DELEGATION_INTEGRITY_FAILURE"
      };
    }

    if (record.status !== "ACTIVE") {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "DELEGATION_NOT_ACTIVE"
      };
    }

    if (record.receivingIdentity !== input.receivingIdentity) {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "RECEIVING_IDENTITY_MISMATCH"
      };
    }

    const requestedAt = input.requestedAt
      ? Date.parse(input.requestedAt)
      : Date.now();

    if (!Number.isFinite(requestedAt)) {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "INVALID_REQUEST_TIMESTAMP"
      };
    }

    if (
      requestedAt < Date.parse(record.validFrom) ||
      requestedAt >= Date.parse(record.validUntil)
    ) {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "DELEGATION_OUTSIDE_VALIDITY_PERIOD"
      };
    }

    if (!record.authorities.includes(input.authority)) {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "AUTHORITY_NOT_DELEGATED"
      };
    }

    if (record.restrictions.includes(input.authority)) {
      return {
        allowed: false,
        delegationId: record.delegationId,
        reason: "DELEGATED_AUTHORITY_RESTRICTED"
      };
    }

    return {
      allowed: true,
      delegationId: record.delegationId,
      reason: "DELEGATION_VERIFIED"
    };
  }

  suspend(delegationId: string, reason: string): void {
    this.changeStatus(delegationId, "SUSPENDED", reason);
  }

  revoke(delegationId: string, reason: string): void {
    this.changeStatus(delegationId, "REVOKED", reason);
  }

  get(delegationId: string): DelegationRecord | undefined {
    const record = this.delegations.get(delegationId);
    return record ? this.clone(record) : undefined;
  }

  list(): DelegationRecord[] {
    return Array.from(this.delegations.values()).map((record) =>
      this.clone(record)
    );
  }

  private changeStatus(
    delegationId: string,
    status: "SUSPENDED" | "REVOKED",
    reason: string
  ): void {
    const record = this.delegations.get(delegationId);

    if (!record) {
      throw new Error("Delegation record not found.");
    }

    if (record.status === "REVOKED") {
      throw new Error("Revoked delegation cannot be changed.");
    }

    record.status = status;

    record.recordHash = this.hashRecord({
      delegationId: record.delegationId,
      issuingIdentity: record.issuingIdentity,
      receivingIdentity: record.receivingIdentity,
      receivingRole: record.receivingRole,
      authorities: record.authorities,
      restrictions: record.restrictions,
      status: record.status,
      issuedAt: record.issuedAt,
      validFrom: record.validFrom,
      validUntil: record.validUntil,
      reason: `${record.reason} | Status change: ${reason}`,
      approvalReference: record.approvalReference
    });

    record.reason = `${record.reason} | Status change: ${reason}`;
  }

  private validateInput(input: CreateDelegationInput): void {
    const required = [
      input.issuingIdentity,
      input.receivingIdentity,
      input.receivingRole,
      input.reason,
      input.approvalReference,
      input.validFrom,
      input.validUntil
    ];

    if (required.some((value) => !value?.trim())) {
      throw new Error("All delegation fields are required.");
    }

    if (input.authorities.length === 0) {
      throw new Error("At least one authority must be delegated.");
    }

    const prohibited = new Set([
      "UNRESTRICTED_FINANCIAL_CONTROL",
      "OWNERSHIP_TRANSFER",
      "GOVERNANCE_AMENDMENT",
      "UNRESTRICTED_LEGAL_AUTHORITY",
      "AUDIT_DISABLEMENT",
      "PERMANENT_EVIDENCE_DELETION"
    ]);

    for (const authority of input.authorities as string[]) {
      if (prohibited.has(authority)) {
        throw new Error(`Prohibited delegation: ${authority}`);
      }
    }
  }

  private hashRecord(value: object): string {
    return createHash("sha256")
      .update(JSON.stringify(value))
      .digest("hex");
  }

  private clone(record: DelegationRecord): DelegationRecord {
    return {
      ...record,
      authorities: [...record.authorities],
      restrictions: [...record.restrictions]
    };
  }
}
