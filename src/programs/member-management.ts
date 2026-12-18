
import { createHash, randomUUID } from "node:crypto";

export type MemberStatus =
  | "PENDING"
  | "ACTIVE"
  | "SUSPENDED"
  | "INACTIVE"
  | "TERMINATED";

export type EnrollmentStatus =
  | "REQUESTED"
  | "APPROVED"
  | "ACTIVE"
  | "COMPLETED"
  | "DECLINED"
  | "CANCELLED";

export interface MemberRecord {
  id: string;
  memberCode: string;
  displayName: string;
  contactReference?: string;
  membershipType: string;
  status: MemberStatus;
  joinedAt?: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface RegisterMemberInput {
  memberCode: string;
  displayName: string;
  membershipType: string;
  contactReference?: string;
}

export interface ProgramEnrollment {
  id: string;
  memberId: string;
  programId: string;
  status: EnrollmentStatus;
  requestedAt: string;
  updatedAt: string;
  reviewedBy?: string;
  version: number;
}

export interface MemberAuthorization {
  actorId: string;
  authorizationReference: string;
  verified: boolean;
  humanApprovalVerified: boolean;
}

export interface MemberAuditEvent {
  id: string;
  entityId: string;
  action: string;
  actorId: string;
  timestamp: string;
  previousHash: string;
  hash: string;
}

export class MemberManagement {
  private readonly members = new Map<string, MemberRecord>();
  private readonly memberCodes = new Map<string, string>();
  private readonly enrollments = new Map<string, ProgramEnrollment>();
  private readonly events: MemberAuditEvent[] = [];

  private readonly genesisHash = "MEMBER_MANAGEMENT_GENESIS";
  private lastHash = this.genesisHash;

  registerMember(
    input: RegisterMemberInput,
    authorization: MemberAuthorization
  ): MemberRecord {
    this.validateAuthorization(authorization);

    if (
      !input.memberCode?.trim() ||
      !input.displayName?.trim() ||
      !input.membershipType?.trim()
    ) {
      throw new Error("Required member registration fields are missing.");
    }

    const code = input.memberCode.trim().toUpperCase();

    if (this.memberCodes.has(code)) {
      throw new Error(`Member code already exists: ${code}`);
    }

    const now = new Date().toISOString();

    const member: MemberRecord = {
      id: randomUUID(),
      memberCode: code,
      displayName: input.displayName.trim(),
      contactReference: input.contactReference?.trim(),
      membershipType: input.membershipType.trim(),
      status: "PENDING",
      createdAt: now,
      updatedAt: now,
      version: 1
    };

    this.members.set(member.id, member);
    this.memberCodes.set(code, member.id);

    this.recordEvent(
      member.id,
      "MEMBER_REGISTERED",
      authorization.actorId
    );

    return this.cloneMember(member);
  }

  getMember(memberId: string): MemberRecord | undefined {
    const member = this.members.get(memberId);
    return member ? this.cloneMember(member) : undefined;
  }

  getMemberByCode(memberCode: string): MemberRecord | undefined {
    const id = this.memberCodes.get(memberCode.trim().toUpperCase());
    return id ? this.getMember(id) : undefined;
  }

  listMembers(filters: {
    status?: MemberStatus;
    membershipType?: string;
  } = {}): MemberRecord[] {
    return [...this.members.values()]
      .filter(member =>
        !filters.status || member.status === filters.status
      )
      .filter(member =>
        !filters.membershipType ||
        member.membershipType.toLowerCase() ===
          filters.membershipType.toLowerCase()
      )
      .map(member => this.cloneMember(member));
  }

  updateMemberStatus(
    memberId: string,
    status: MemberStatus,
    authorization: MemberAuthorization
  ): MemberRecord {
    this.validateAuthorization(authorization);

    const member = this.requireMember(memberId);

    if (
      member.status === "TERMINATED" &&
      status !== "TERMINATED"
    ) {
      throw new Error(
        "Terminated membership cannot be reactivated through this operation."
      );
    }

    member.status = status;
    member.updatedAt = new Date().toISOString();
    member.version += 1;

    if (status === "ACTIVE" && !member.joinedAt) {
      member.joinedAt = member.updatedAt;
    }

    this.recordEvent(
      memberId,
      `MEMBER_STATUS_CHANGED_TO_${status}`,
      authorization.actorId
    );

    return this.cloneMember(member);
  }

  requestEnrollment(
    memberId: string,
    programId: string,
    authorization: MemberAuthorization
  ): ProgramEnrollment {
    this.validateAuthorization(authorization);

    if (!programId.trim()) {
      throw new Error("A program ID is required.");
    }

    const member = this.requireMember(memberId);

    if (member.status !== "ACTIVE") {
      throw new Error("Only active members can request enrollment.");
    }

    const existing = [...this.enrollments.values()].find(
      enrollment =>
        enrollment.memberId === memberId &&
        enrollment.programId === programId &&
        !["DECLINED", "CANCELLED", "COMPLETED"].includes(
          enrollment.status
        )
    );

    if (existing) {
      throw new Error("An active enrollment already exists.");
    }

    const now = new Date().toISOString();

    const enrollment: ProgramEnrollment = {
      id: randomUUID(),
      memberId,
      programId,
      status: "REQUESTED",
      requestedAt: now,
      updatedAt: now,
      version: 1
    };

    this.enrollments.set(enrollment.id, enrollment);

    this.recordEvent(
      enrollment.id,
      "PROGRAM_ENROLLMENT_REQUESTED",
      authorization.actorId
    );

    return this.cloneEnrollment(enrollment);
  }

  reviewEnrollment(
    enrollmentId: string,
    status: "APPROVED" | "DECLINED",
    authorization: MemberAuthorization
  ): ProgramEnrollment {
    this.validateAuthorization(authorization);

    const enrollment = this.requireEnrollment(enrollmentId);

    if (enrollment.status !== "REQUESTED") {
      throw new Error("Only requested enrollments can be reviewed.");
    }

    if (enrollment.memberId === authorization.actorId) {
      throw new Error("A member cannot review their own enrollment.");
    }

    enrollment.status = status;
    enrollment.reviewedBy = authorization.actorId;
    enrollment.updatedAt = new Date().toISOString();
    enrollment.version += 1;

    this.recordEvent(
      enrollmentId,
      `ENROLLMENT_${status}`,
      authorization.actorId
    );

    return this.cloneEnrollment(enrollment);
  }

  updateEnrollmentStatus(
    enrollmentId: string,
    status: "ACTIVE" | "COMPLETED" | "CANCELLED",
    authorization: MemberAuthorization
  ): ProgramEnrollment {
    this.validateAuthorization(authorization);

    const enrollment = this.requireEnrollment(enrollmentId);

    const allowed: Record<EnrollmentStatus, EnrollmentStatus[]> = {
      REQUESTED: [],
      APPROVED: ["ACTIVE", "CANCELLED"],
      ACTIVE: ["COMPLETED", "CANCELLED"],
      COMPLETED: [],
      DECLINED: [],
      CANCELLED: []
    };

    if (!allowed[enrollment.status].includes(status)) {
      throw new Error(
        `Invalid enrollment transition: ${enrollment.status} -> ${status}`
      );
    }

    enrollment.status = status;
    enrollment.updatedAt = new Date().toISOString();
    enrollment.version += 1;

    this.recordEvent(
      enrollmentId,
      `ENROLLMENT_STATUS_CHANGED_TO_${status}`,
      authorization.actorId
    );

    return this.cloneEnrollment(enrollment);
  }

  listEnrollments(filters: {
    memberId?: string;
    programId?: string;
    status?: EnrollmentStatus;
  } = {}): ProgramEnrollment[] {
    return [...this.enrollments.values()]
      .filter(enrollment =>
        !filters.memberId || enrollment.memberId === filters.memberId
      )
      .filter(enrollment =>
        !filters.programId || enrollment.programId === filters.programId
      )
      .filter(enrollment =>
        !filters.status || enrollment.status === filters.status
      )
      .map(enrollment => this.cloneEnrollment(enrollment));
  }

  getAuditEvents(entityId: string): MemberAuditEvent[] {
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

  private validateAuthorization(
    authorization: MemberAuthorization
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

  private requireMember(memberId: string): MemberRecord {
    const member = this.members.get(memberId);

    if (!member) {
      throw new Error(`Member not found: ${memberId}`);
    }

    return member;
  }

  private requireEnrollment(
    enrollmentId: string
  ): ProgramEnrollment {
    const enrollment = this.enrollments.get(enrollmentId);

    if (!enrollment) {
      throw new Error(`Enrollment not found: ${enrollmentId}`);
    }

    return enrollment;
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

    const event: MemberAuditEvent = {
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

  private cloneMember(member: MemberRecord): MemberRecord {
    return { ...member };
  }

  private cloneEnrollment(
    enrollment: ProgramEnrollment
  ): ProgramEnrollment {
    return { ...enrollment };
  }
}
