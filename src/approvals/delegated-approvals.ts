import { randomUUID } from "node:crypto";

export type DelegationStatus =
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED"
  | "EXPIRED";

export type DelegationRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface DelegationInput {
  delegatorId: string;
  delegateId: string;
  permittedOperations: string[];
  permittedResources: string[];
  maximumRisk: DelegationRisk;
  reason: string;
  validFrom: string;
  expiresAt: string;
  authorizationReference: string;
}

export interface DelegationRecord extends DelegationInput {
  id: string;
  status: DelegationStatus;
  createdAt: string;
  updatedAt: string;
  revokedAt?: string;
  revokedBy?: string;
  revocationReason?: string;
}

export interface DelegationCheck {
  authorized: boolean;
  delegationId?: string;
  reason: string;
  checkedAt: string;
}

export class DelegatedApprovals {
  private delegations = new Map<string, DelegationRecord>();

  private readonly riskWeights: Record<DelegationRisk, number> = {
    LOW: 1,
    MEDIUM: 2,
    HIGH: 3,
    CRITICAL: 4
  };

  createDelegation(input: DelegationInput): DelegationRecord {
    if (
      !input.delegatorId.trim() ||
      !input.delegateId.trim() ||
      !input.reason.trim() ||
      !input.authorizationReference.trim()
    ) {
      throw new Error("Required delegation fields are missing.");
    }

    if (input.delegatorId === input.delegateId) {
      throw new Error("A person cannot delegate authority to themselves.");
    }

    if (
      input.permittedOperations.length === 0 ||
      input.permittedResources.length === 0
    ) {
      throw new Error(
        "Delegation must identify permitted operations and resources."
      );
    }

    const validFrom = Date.parse(input.validFrom);
    const expiresAt = Date.parse(input.expiresAt);

    if (
      Number.isNaN(validFrom) ||
      Number.isNaN(expiresAt) ||
      expiresAt <= validFrom
    ) {
      throw new Error("Delegation validity dates are invalid.");
    }

    const now = new Date().toISOString();

    const delegation: DelegationRecord = {
      ...input,
      permittedOperations: [...input.permittedOperations],
      permittedResources: [...input.permittedResources],
      id: randomUUID(),
      status: "PENDING",
      createdAt: now,
      updatedAt: now
    };

    this.delegations.set(delegation.id, delegation);

    return structuredClone(delegation);
  }

  activateDelegation(
    delegationId: string,
    authorizationVerified: boolean
  ): DelegationRecord {
    const delegation = this.requireDelegation(delegationId);

    if (delegation.status !== "PENDING") {
      throw new Error("Only pending delegations can be activated.");
    }

    if (!authorizationVerified) {
      throw new Error(
        "Delegator authority must be independently verified."
      );
    }

    const now = Date.now();

    if (
      now < Date.parse(delegation.validFrom) ||
      now >= Date.parse(delegation.expiresAt)
    ) {
      throw new Error("Delegation is outside its validity period.");
    }

    delegation.status = "ACTIVE";
    delegation.updatedAt = new Date().toISOString();

    return structuredClone(delegation);
  }

  checkDelegation(
    delegateId: string,
    operation: string,
    resource: string,
    risk: DelegationRisk,
    referenceTime: Date = new Date()
  ): DelegationCheck {
    const checkedAt = referenceTime.toISOString();

    const delegation = Array.from(this.delegations.values()).find(
      (item) =>
        item.delegateId === delegateId &&
        item.status === "ACTIVE" &&
        item.permittedOperations.includes(operation) &&
        item.permittedResources.includes(resource)
    );

    if (!delegation) {
      return {
        authorized: false,
        reason: "No matching active delegation was found.",
        checkedAt
      };
    }

    if (
      referenceTime.getTime() < Date.parse(delegation.validFrom) ||
      referenceTime.getTime() >= Date.parse(delegation.expiresAt)
    ) {
      return {
        authorized: false,
        delegationId: delegation.id,
        reason: "Delegation is outside its authorized validity period.",
        checkedAt
      };
    }

    if (
      this.riskWeights[risk] >
      this.riskWeights[delegation.maximumRisk]
    ) {
      return {
        authorized: false,
        delegationId: delegation.id,
        reason: "Requested risk exceeds delegated authority.",
        checkedAt
      };
    }

    if (risk === "CRITICAL") {
      return {
        authorized: false,
        delegationId: delegation.id,
        reason: "Critical-risk decisions require separate human authorization.",
        checkedAt
      };
    }

    return {
      authorized: true,
      delegationId: delegation.id,
      reason: "Request falls within configured delegation limits.",
      checkedAt
    };
  }

  suspendDelegation(
    delegationId: string,
    actor: string,
    reason: string
  ): DelegationRecord {
    const delegation = this.requireDelegation(delegationId);

    if (delegation.status !== "ACTIVE") {
      throw new Error("Only active delegations can be suspended.");
    }

    if (!actor.trim() || !reason.trim()) {
      throw new Error("Suspension actor and reason are required.");
    }

    delegation.status = "SUSPENDED";
    delegation.updatedAt = new Date().toISOString();

    return structuredClone(delegation);
  }

  revokeDelegation(
    delegationId: string,
    actor: string,
    reason: string
  ): DelegationRecord {
    const delegation = this.requireDelegation(delegationId);

    if (
      delegation.status === "REVOKED" ||
      delegation.status === "EXPIRED"
    ) {
      throw new Error("Delegation is already inactive.");
    }

    if (!actor.trim() || !reason.trim()) {
      throw new Error("Revocation actor and reason are required.");
    }

    const now = new Date().toISOString();

    delegation.status = "REVOKED";
    delegation.revokedAt = now;
    delegation.revokedBy = actor;
    delegation.revocationReason = reason;
    delegation.updatedAt = now;

    return structuredClone(delegation);
  }

  expireDelegations(
    referenceTime: Date = new Date()
  ): DelegationRecord[] {
    const expired: DelegationRecord[] = [];

    for (const delegation of this.delegations.values()) {
      if (
        delegation.status === "ACTIVE" &&
        Date.parse(delegation.expiresAt) <= referenceTime.getTime()
      ) {
        delegation.status = "EXPIRED";
        delegation.updatedAt = referenceTime.toISOString();

        expired.push(structuredClone(delegation));
      }
    }

    return expired;
  }

  getDelegation(
    delegationId: string
  ): DelegationRecord | undefined {
    const delegation = this.delegations.get(delegationId);

    return delegation ? structuredClone(delegation) : undefined;
  }

  listDelegations(): DelegationRecord[] {
    return Array.from(this.delegations.values()).map((delegation) =>
      structuredClone(delegation)
    );
  }

  private requireDelegation(
    delegationId: string
  ): DelegationRecord {
    const delegation = this.delegations.get(delegationId);

    if (!delegation) {
      throw new Error(`Delegation not found: ${delegationId}`);
    }

    return delegation;
  }
}
