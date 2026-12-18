
import { createHash, randomUUID } from "node:crypto";

export type AgencyStatus =
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "INACTIVE";

export type ReferralStatus =
  | "CREATED"
  | "SUBMITTED"
  | "ACCEPTED"
  | "DECLINED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED"
  | "ESCALATED";

export interface AgencyRecord {
  id: string;
  agencyCode: string;
  name: string;
  department: string;
  contactReference: string;
  serviceCategories: string[];
  status: AgencyStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface RegisterAgencyInput {
  agencyCode: string;
  name: string;
  department: string;
  contactReference: string;
  serviceCategories: string[];
}

export interface AgencyReferral {
  id: string;
  sourceAgencyId: string;
  destinationAgencyId: string;
  programId: string;
  serviceCategory: string;
  caseReference: string;
  purpose: string;
  status: ReferralStatus;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateReferralInput {
  sourceAgencyId: string;
  destinationAgencyId: string;
  programId: string;
  serviceCategory: string;
  caseReference: string;
  purpose: string;
}

export interface AgencyAuthorization {
  actorId: string;
  authorizationReference: string;
  verified: boolean;
  humanApprovalVerified: boolean;
}

export interface AgencyAuditEvent {
  id: string;
  entityId: string;
  action: string;
  actorId: string;
  timestamp: string;
  previousHash: string;
  hash: string;
}

export class AgencyCoordination {
  private readonly agencies = new Map<string, AgencyRecord>();
  private readonly agencyCodes = new Map<string, string>();
  private readonly referrals = new Map<string, AgencyReferral>();
  private readonly events: AgencyAuditEvent[] = [];

  private readonly genesisHash = "AGENCY_COORDINATION_GENESIS";
  private lastHash = this.genesisHash;

  registerAgency(
    input: RegisterAgencyInput,
    authorization: AgencyAuthorization
  ): AgencyRecord {
    this.validateAuthorization(authorization);

    if (
      !input.agencyCode?.trim() ||
      !input.name?.trim() ||
      !input.department?.trim() ||
      !input.contactReference?.trim() ||
      !Array.isArray(input.serviceCategories) ||
      input.serviceCategories.length === 0
    ) {
      throw new Error("Required agency registration fields are missing.");
    }

    const code = input.agencyCode.trim().toUpperCase();

    if (this.agencyCodes.has(code)) {
      throw new Error(`Agency code already exists: ${code}`);
    }

    const now = new Date().toISOString();

    const agency: AgencyRecord = {
      id: randomUUID(),
      agencyCode: code,
      name: input.name.trim(),
      department: input.department.trim(),
      contactReference: input.contactReference.trim(),
      serviceCategories: input.serviceCategories.map(value => {
        if (!value.trim()) {
          throw new Error("Service categories cannot be empty.");
        }

        return value.trim();
      }),
      status: "PENDING",
      createdAt: now,
      updatedAt: now,
      version: 1
    };

    this.agencies.set(agency.id, agency);
    this.agencyCodes.set(code, agency.id);

    this.recordEvent(
      agency.id,
      "AGENCY_REGISTERED",
      authorization.actorId
    );

    return this.cloneAgency(agency);
  }

  getAgency(agencyId: string): AgencyRecord | undefined {
    const agency = this.agencies.get(agencyId);
    return agency ? this.cloneAgency(agency) : undefined;
  }

  getAgencyByCode(code: string): AgencyRecord | undefined {
    const id = this.agencyCodes.get(code.trim().toUpperCase());
    return id ? this.getAgency(id) : undefined;
  }

  listAgencies(filters: {
    status?: AgencyStatus;
    department?: string;
    serviceCategory?: string;
  } = {}): AgencyRecord[] {
    return [...this.agencies.values()]
      .filter(agency =>
        !filters.status || agency.status === filters.status
      )
      .filter(agency =>
        !filters.department ||
        agency.department.toLowerCase() ===
          filters.department.toLowerCase()
      )
      .filter(agency =>
        !filters.serviceCategory ||
        agency.serviceCategories.some(category =>
          category.toLowerCase() ===
            filters.serviceCategory!.toLowerCase()
        )
      )
      .map(agency => this.cloneAgency(agency));
  }

  updateAgencyStatus(
    agencyId: string,
    status: AgencyStatus,
    authorization: AgencyAuthorization
  ): AgencyRecord {
    this.validateAuthorization(authorization);

    const agency = this.requireAgency(agencyId);

    agency.status = status;
    agency.updatedAt = new Date().toISOString();
    agency.version += 1;

    this.recordEvent(
      agencyId,
      `AGENCY_STATUS_CHANGED_TO_${status}`,
      authorization.actorId
    );

    return this.cloneAgency(agency);
  }

  createReferral(
    input: CreateReferralInput,
    authorization: AgencyAuthorization
  ): AgencyReferral {
    this.validateAuthorization(authorization);

    if (
      !input.programId?.trim() ||
      !input.serviceCategory?.trim() ||
      !input.caseReference?.trim() ||
      !input.purpose?.trim()
    ) {
      throw new Error("Required referral fields are missing.");
    }

    if (input.sourceAgencyId === input.destinationAgencyId) {
      throw new Error("Source and destination agencies must be different.");
    }

    const source = this.requireAgency(input.sourceAgencyId);
    const destination = this.requireAgency(input.destinationAgencyId);

    if (source.status !== "ACTIVE" || destination.status !== "ACTIVE") {
      throw new Error("Both agencies must be active to exchange referrals.");
    }

    const category = input.serviceCategory.trim();

    if (
      !destination.serviceCategories.some(
        item => item.toLowerCase() === category.toLowerCase()
      )
    ) {
      throw new Error(
        "Destination agency is not registered for this service category."
      );
    }

    const now = new Date().toISOString();

    const referral: AgencyReferral = {
      id: randomUUID(),
      sourceAgencyId: source.id,
      destinationAgencyId: destination.id,
      programId: input.programId.trim(),
      serviceCategory: category,
      caseReference: input.caseReference.trim(),
      purpose: input.purpose.trim(),
      status: "CREATED",
      createdBy: authorization.actorId,
      createdAt: now,
      updatedAt: now,
      version: 1
    };

    this.referrals.set(referral.id, referral);

    this.recordEvent(
      referral.id,
      "AGENCY_REFERRAL_CREATED",
      authorization.actorId
    );

    return this.cloneReferral(referral);
  }

  getReferral(referralId: string): AgencyReferral | undefined {
    const referral = this.referrals.get(referralId);
    return referral ? this.cloneReferral(referral) : undefined;
  }

  listReferrals(filters: {
    agencyId?: string;
    status?: ReferralStatus;
    programId?: string;
  } = {}): AgencyReferral[] {
    return [...this.referrals.values()]
      .filter(referral =>
        !filters.agencyId ||
        referral.sourceAgencyId === filters.agencyId ||
        referral.destinationAgencyId === filters.agencyId
      )
      .filter(referral =>
        !filters.status || referral.status === filters.status
      )
      .filter(referral =>
        !filters.programId || referral.programId === filters.programId
      )
      .map(referral => this.cloneReferral(referral));
  }

  updateReferralStatus(
    referralId: string,
    status: ReferralStatus,
    authorization: AgencyAuthorization
  ): AgencyReferral {
    this.validateAuthorization(authorization);

    const referral = this.requireReferral(referralId);

    this.validateReferralTransition(referral.status, status);

    referral.status = status;
    referral.updatedAt = new Date().toISOString();
    referral.version += 1;

    this.recordEvent(
      referralId,
      `REFERRAL_STATUS_CHANGED_TO_${status}`,
      authorization.actorId
    );

    return this.cloneReferral(referral);
  }

  getAuditEvents(entityId: string): AgencyAuditEvent[] {
    return this.events
      .filter(event => event.entityId === entityId)
      .map(event => ({ ...event }));
  }

  verifyAuditChain(): boolean {
    let previousHash = this.genesisHash;

    for (const event of this.events) {
      if (event.previousHash !== previousHash) {
        return false;
      }

      const expectedHash = this.hash({
        id: event.id,
        entityId: event.entityId,
        action: event.action,
        actorId: event.actorId,
        timestamp: event.timestamp,
        previousHash: event.previousHash
      });

      if (expectedHash !== event.hash) {
        return false;
      }

      previousHash = event.hash;
    }

    return previousHash === this.lastHash;
  }

  private validateReferralTransition(
    current: ReferralStatus,
    next: ReferralStatus
  ): void {
    const allowed: Record<ReferralStatus, ReferralStatus[]> = {
      CREATED: ["SUBMITTED", "CANCELLED"],
      SUBMITTED: ["ACCEPTED", "DECLINED", "ESCALATED", "CANCELLED"],
      ACCEPTED: ["IN_PROGRESS", "ESCALATED", "CANCELLED"],
      DECLINED: [],
      IN_PROGRESS: ["COMPLETED", "ESCALATED", "CANCELLED"],
      COMPLETED: [],
      CANCELLED: [],
      ESCALATED: ["SUBMITTED", "ACCEPTED", "CANCELLED"]
    };

    if (!allowed[current].includes(next)) {
      throw new Error(
        `Invalid referral transition: ${current} -> ${next}`
      );
    }
  }

  private validateAuthorization(
    authorization: AgencyAuthorization
  ): void {
    if (
      !authorization ||
      !authorization.actorId.trim() ||
      !authorization.authorizationReference.trim() ||
      authorization.verified !== true ||
      authorization.humanApprovalVerified !== true
    ) {
      throw new Error(
        "Verified authorization and human approval are required."
      );
    }
  }

  private requireAgency(agencyId: string): AgencyRecord {
    const agency = this.agencies.get(agencyId);

    if (!agency) {
      throw new Error(`Agency not found: ${agencyId}`);
    }

    return agency;
  }

  private requireReferral(referralId: string): AgencyReferral {
    const referral = this.referrals.get(referralId);

    if (!referral) {
      throw new Error(`Referral not found: ${referralId}`);
    }

    return referral;
  }

  private recordEvent(
    entityId: string,
    action: string,
    actorId: string
  ): void {
    const data = {
      id: randomUUID(),
      entityId,
      action,
      actorId,
      timestamp: new Date().toISOString(),
      previousHash: this.lastHash
    };

    const event: AgencyAuditEvent = {
      ...data,
      hash: this.hash(data)
    };

    this.events.push(event);
    this.lastHash = event.hash;
  }

  private hash(data: object): string {
    return createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");
  }

  private cloneAgency(agency: AgencyRecord): AgencyRecord {
    return {
      ...agency,
      serviceCategories: [...agency.serviceCategories]
    };
  }

  private cloneReferral(referral: AgencyReferral): AgencyReferral {
    return { ...referral };
  }
}
