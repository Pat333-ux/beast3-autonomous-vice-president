
import { createHash } from "node:crypto";

export type PolicyStatus = "DRAFT" | "PUBLISHED";

export interface PolicyDocument {
  policyId: string;
  name: string;
  version: string;
  content: string;
  description?: string;
}

export interface PolicyVersionRecord extends PolicyDocument {
  status: PolicyStatus;
  contentHash: string;
  publishedBy: string;
  publishedAt: string;
}

export interface PolicyChangeRequest {
  document: PolicyDocument;
  actorId: string;
  humanApprovalVerified: boolean;
  activate?: boolean;
}

export interface PolicyVersioningOptions {
  requireHumanApproval?: boolean;
}

export class PolicyVersioning {
  private readonly versions = new Map<
    string,
    Map<string, PolicyVersionRecord>
  >();

  private readonly activeVersions = new Map<string, string>();

  private readonly requireHumanApproval: boolean;

  constructor(options: PolicyVersioningOptions = {}) {
    this.requireHumanApproval =
      options.requireHumanApproval ?? true;
  }

  private validateDocument(document: PolicyDocument): void {
    if (
      !document.policyId?.trim() ||
      !document.name?.trim() ||
      !document.version?.trim() ||
      !document.content?.trim()
    ) {
      throw new Error("Policy ID, name, version and content are required.");
    }

    if (!/^\d+\.\d+\.\d+$/.test(document.version)) {
      throw new Error(
        "Policy version must use numeric major.minor.patch format."
      );
    }
  }

  private validateActor(actorId: string): void {
    if (!actorId?.trim()) {
      throw new Error("A verified actor identity is required.");
    }
  }

  private createHash(document: PolicyDocument): string {
    const canonicalContent = JSON.stringify({
      policyId: document.policyId,
      name: document.name,
      version: document.version,
      content: document.content,
      description: document.description ?? ""
    });

    return createHash("sha256")
      .update(canonicalContent)
      .digest("hex");
  }

  private requireApproval(verified: boolean): void {
    if (this.requireHumanApproval && verified !== true) {
      throw new Error(
        "Human approval is required for policy publication or activation."
      );
    }
  }

  publish(request: PolicyChangeRequest): PolicyVersionRecord {
    const { document, actorId, humanApprovalVerified } = request;

    this.validateDocument(document);
    this.validateActor(actorId);
    this.requireApproval(humanApprovalVerified);

    let policyVersions = this.versions.get(document.policyId);

    if (!policyVersions) {
      policyVersions = new Map<string, PolicyVersionRecord>();
      this.versions.set(document.policyId, policyVersions);
    }

    if (policyVersions.has(document.version)) {
      throw new Error(
        `Policy version ${document.version} already exists. Published versions cannot be overwritten.`
      );
    }

    const record: PolicyVersionRecord = Object.freeze({
      ...document,
      status: "PUBLISHED",
      contentHash: this.createHash(document),
      publishedBy: actorId,
      publishedAt: new Date().toISOString()
    });

    policyVersions.set(document.version, record);

    if (request.activate === true) {
      this.activeVersions.set(document.policyId, document.version);
    }

    return record;
  }

  getVersion(
    policyId: string,
    version: string
  ): PolicyVersionRecord | undefined {
    return this.versions.get(policyId)?.get(version);
  }

  getActive(policyId: string): PolicyVersionRecord | undefined {
    const activeVersion = this.activeVersions.get(policyId);

    if (!activeVersion) {
      return undefined;
    }

    return this.getVersion(policyId, activeVersion);
  }

  listVersions(policyId: string): PolicyVersionRecord[] {
    const policyVersions = this.versions.get(policyId);

    if (!policyVersions) {
      return [];
    }

    return Array.from(policyVersions.values()).sort((a, b) =>
      a.publishedAt.localeCompare(b.publishedAt)
    );
  }

  activateVersion(
    policyId: string,
    version: string,
    actorId: string,
    humanApprovalVerified: boolean
  ): PolicyVersionRecord {
    this.validateActor(actorId);
    this.requireApproval(humanApprovalVerified);

    const record = this.getVersion(policyId, version);

    if (!record) {
      throw new Error("Requested policy version does not exist.");
    }

    if (!this.verifyIntegrity(policyId, version)) {
      throw new Error("Policy integrity verification failed.");
    }

    this.activeVersions.set(policyId, version);

    return record;
  }

  verifyIntegrity(policyId: string, version: string): boolean {
    const record = this.getVersion(policyId, version);

    if (!record) {
      return false;
    }

    const expectedHash = this.createHash({
      policyId: record.policyId,
      name: record.name,
      version: record.version,
      content: record.content,
      description: record.description
    });

    return expectedHash === record.contentHash;
  }

  compareVersions(
    policyId: string,
    firstVersion: string,
    secondVersion: string
  ): {
    first?: PolicyVersionRecord;
    second?: PolicyVersionRecord;
    identicalContent: boolean;
  } {
    const first = this.getVersion(policyId, firstVersion);
    const second = this.getVersion(policyId, secondVersion);

    return {
      first,
      second,
      identicalContent:
        first !== undefined &&
        second !== undefined &&
        first.contentHash === second.contentHash
    };
  }

  getActiveVersionNumber(policyId: string): string | undefined {
    return this.activeVersions.get(policyId);
  }
}
