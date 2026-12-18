
import { createHash, randomUUID } from "node:crypto";

export type ExecutiveIdentityStatus =
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "REVOKED";

export interface ExecutiveIdentityRecord {
  identityId: string;
  systemName: string;
  organizationName: string;
  systemRole: string;
  humanSupervisor: string;
  status: ExecutiveIdentityStatus;
  createdAt: string;
  updatedAt: string;
  identityHash: string;
}

export interface ExecutiveIdentityOptions {
  systemName: string;
  organizationName: string;
  humanSupervisor: string;
  initialStatus?: ExecutiveIdentityStatus;
}

export class ExecutiveIdentity {
  private record: ExecutiveIdentityRecord;

  constructor(options: ExecutiveIdentityOptions) {
    if (!options.systemName?.trim()) {
      throw new Error("System name is required.");
    }

    if (!options.organizationName?.trim()) {
      throw new Error("Organization name is required.");
    }

    if (!options.humanSupervisor?.trim()) {
      throw new Error("Human supervisor is required.");
    }

    const now = new Date().toISOString();

    const identity = {
      identityId: randomUUID(),
      systemName: options.systemName,
      organizationName: options.organizationName,
      systemRole: "Delegated Autonomous Vice President System",
      humanSupervisor: options.humanSupervisor,
      status: options.initialStatus ?? "PENDING",
      createdAt: now,
      updatedAt: now
    };

    this.record = {
      ...identity,
      identityHash: this.calculateHash(identity)
    };
  }

  getIdentity(): Readonly<ExecutiveIdentityRecord> {
    return Object.freeze({ ...this.record });
  }

  activate(): ExecutiveIdentityRecord {
    this.ensureNotRevoked();

    this.updateStatus("ACTIVE");
    return this.getIdentity() as ExecutiveIdentityRecord;
  }

  suspend(): ExecutiveIdentityRecord {
    this.ensureNotRevoked();

    this.updateStatus("SUSPENDED");
    return this.getIdentity() as ExecutiveIdentityRecord;
  }

  revoke(): ExecutiveIdentityRecord {
    this.updateStatus("REVOKED");
    return this.getIdentity() as ExecutiveIdentityRecord;
  }

  verifyIntegrity(): boolean {
    const {
      identityHash,
      ...identityContent
    } = this.record;

    return identityHash === this.calculateHash(identityContent);
  }

  private updateStatus(
    status: ExecutiveIdentityStatus
  ): void {
    const updated = {
      identityId: this.record.identityId,
      systemName: this.record.systemName,
      organizationName: this.record.organizationName,
      systemRole: this.record.systemRole,
      humanSupervisor: this.record.humanSupervisor,
      status,
      createdAt: this.record.createdAt,
      updatedAt: new Date().toISOString()
    };

    this.record = {
      ...updated,
      identityHash: this.calculateHash(updated)
    };
  }

  private ensureNotRevoked(): void {
    if (this.record.status === "REVOKED") {
      throw new Error(
        "A revoked executive identity cannot be reactivated."
      );
    }
  }

  private calculateHash(
    identity: Omit<ExecutiveIdentityRecord, "identityHash">
  ): string {
    const canonical = JSON.stringify(identity);

    return createHash("sha256")
      .update(canonical)
      .digest("hex");
  }
}
