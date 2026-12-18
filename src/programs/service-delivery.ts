
import { randomUUID, createHash } from "node:crypto";

export type ServiceStatus =
  | "REQUESTED"
  | "UNDER_REVIEW"
  | "APPROVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "DECLINED"
  | "CANCELLED"
  | "ESCALATED";

export type ServicePriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "URGENT";

export interface ServiceRequest {
  id: string;
  programId: string;
  serviceCode: string;
  title: string;
  description: string;
  department: string;
  requestedBy: string;
  priority: ServicePriority;
  status: ServiceStatus;
  assignedTo?: string;
  createdAt: string;
  updatedAt: string;
  dueDate?: string;
  completionNotes?: string;
  version: number;
}

export interface CreateServiceRequest {
  programId: string;
  serviceCode: string;
  title: string;
  description: string;
  department: string;
  requestedBy: string;
  priority?: ServicePriority;
  dueDate?: string;
}

export interface ServiceAuthorization {
  actorId: string;
  authorizationReference: string;
  verified: boolean;
  humanApprovalVerified: boolean;
}

export interface ServiceEvent {
  id: string;
  serviceRequestId: string;
  action: string;
  actorId: string;
  timestamp: string;
  previousHash: string;
  hash: string;
}

export class ServiceDelivery {
  private readonly requests = new Map<string, ServiceRequest>();
  private readonly events: ServiceEvent[] = [];

  private readonly genesisHash = "SERVICE_DELIVERY_GENESIS";
  private lastHash = this.genesisHash;

  createRequest(
    input: CreateServiceRequest,
    authorization: ServiceAuthorization
  ): ServiceRequest {
    this.validateAuthorization(authorization);
    this.validateInput(input);

    const now = new Date().toISOString();

    const request: ServiceRequest = {
      id: randomUUID(),
      programId: input.programId,
      serviceCode: input.serviceCode.trim().toUpperCase(),
      title: input.title.trim(),
      description: input.description.trim(),
      department: input.department.trim(),
      requestedBy: input.requestedBy.trim(),
      priority: input.priority ?? "NORMAL",
      status: "REQUESTED",
      createdAt: now,
      updatedAt: now,
      dueDate: input.dueDate,
      version: 1
    };

    this.requests.set(request.id, request);

    this.recordEvent(
      request.id,
      "SERVICE_REQUEST_CREATED",
      authorization.actorId
    );

    return this.clone(request);
  }

  getRequest(requestId: string): ServiceRequest | undefined {
    const request = this.requests.get(requestId);
    return request ? this.clone(request) : undefined;
  }

  listRequests(filters: {
    programId?: string;
    department?: string;
    status?: ServiceStatus;
    priority?: ServicePriority;
  } = {}): ServiceRequest[] {
    return [...this.requests.values()]
      .filter(item => !filters.programId ||
        item.programId === filters.programId)
      .filter(item => !filters.department ||
        item.department.toLowerCase() ===
          filters.department.toLowerCase())
      .filter(item => !filters.status ||
        item.status === filters.status)
      .filter(item => !filters.priority ||
        item.priority === filters.priority)
      .sort((a, b) =>
        this.priorityRank(b.priority) - this.priorityRank(a.priority)
      )
      .map(item => this.clone(item));
  }

  assignRequest(
    requestId: string,
    assigneeId: string,
    authorization: ServiceAuthorization
  ): ServiceRequest {
    this.validateAuthorization(authorization);

    if (!assigneeId.trim()) {
      throw new Error("A valid assignee is required.");
    }

    const request = this.requireRequest(requestId);

    if (["COMPLETED", "DECLINED", "CANCELLED"].includes(request.status)) {
      throw new Error("Closed requests cannot be reassigned.");
    }

    request.assignedTo = assigneeId.trim();
    request.updatedAt = new Date().toISOString();
    request.version += 1;

    this.recordEvent(
      requestId,
      "SERVICE_REQUEST_ASSIGNED",
      authorization.actorId
    );

    return this.clone(request);
  }

  changeStatus(
    requestId: string,
    status: ServiceStatus,
    authorization: ServiceAuthorization
  ): ServiceRequest {
    this.validateAuthorization(authorization);

    const request = this.requireRequest(requestId);

    this.validateTransition(request.status, status);

    request.status = status;
    request.updatedAt = new Date().toISOString();
    request.version += 1;

    this.recordEvent(
      requestId,
      `STATUS_CHANGED_TO_${status}`,
      authorization.actorId
    );

    return this.clone(request);
  }

  completeRequest(
    requestId: string,
    completionNotes: string,
    authorization: ServiceAuthorization
  ): ServiceRequest {
    this.validateAuthorization(authorization);

    if (!completionNotes.trim()) {
      throw new Error("Completion notes are required.");
    }

    const request = this.requireRequest(requestId);

    if (
      request.status !== "IN_PROGRESS" &&
      request.status !== "APPROVED"
    ) {
      throw new Error(
        "Only approved or in-progress requests can be completed."
      );
    }

    request.status = "COMPLETED";
    request.completionNotes = completionNotes.trim();
    request.updatedAt = new Date().toISOString();
    request.version += 1;

    this.recordEvent(
      requestId,
      "SERVICE_REQUEST_COMPLETED",
      authorization.actorId
    );

    return this.clone(request);
  }

  escalateRequest(
    requestId: string,
    reason: string,
    authorization: ServiceAuthorization
  ): ServiceRequest {
    this.validateAuthorization(authorization);

    if (!reason.trim()) {
      throw new Error("An escalation reason is required.");
    }

    const request = this.requireRequest(requestId);

    if (
      ["COMPLETED", "DECLINED", "CANCELLED"].includes(request.status)
    ) {
      throw new Error("Closed requests cannot be escalated.");
    }

    request.status = "ESCALATED";
    request.updatedAt = new Date().toISOString();
    request.version += 1;

    this.recordEvent(
      requestId,
      `SERVICE_ESCALATED: ${reason.trim()}`,
      authorization.actorId
    );

    return this.clone(request);
  }

  getEvents(requestId: string): ServiceEvent[] {
    return this.events
      .filter(event => event.serviceRequestId === requestId)
      .map(event => ({ ...event }));
  }

  verifyEventChain(): boolean {
    let previousHash = this.genesisHash;

    for (const event of this.events) {
      if (event.previousHash !== previousHash) {
        return false;
      }

      const expectedHash = this.hash({
        id: event.id,
        serviceRequestId: event.serviceRequestId,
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

  private validateTransition(
    current: ServiceStatus,
    next: ServiceStatus
  ): void {
    const transitions: Record<ServiceStatus, ServiceStatus[]> = {
      REQUESTED: ["UNDER_REVIEW", "DECLINED", "CANCELLED", "ESCALATED"],
      UNDER_REVIEW: ["APPROVED", "DECLINED", "CANCELLED", "ESCALATED"],
      APPROVED: ["IN_PROGRESS", "COMPLETED", "CANCELLED", "ESCALATED"],
      IN_PROGRESS: ["COMPLETED", "ESCALATED", "CANCELLED"],
      COMPLETED: [],
      DECLINED: [],
      CANCELLED: [],
      ESCALATED: ["UNDER_REVIEW", "CANCELLED"]
    };

    if (!transitions[current].includes(next)) {
      throw new Error(
        `Invalid service transition: ${current} -> ${next}`
      );
    }
  }

  private validateAuthorization(
    authorization: ServiceAuthorization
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

  private validateInput(input: CreateServiceRequest): void {
    if (
      !input.programId?.trim() ||
      !input.serviceCode?.trim() ||
      !input.title?.trim() ||
      !input.description?.trim() ||
      !input.department?.trim() ||
      !input.requestedBy?.trim()
    ) {
      throw new Error("Required service request fields are missing.");
    }

    if (
      input.dueDate &&
      Number.isNaN(Date.parse(input.dueDate))
    ) {
      throw new Error("Invalid service due date.");
    }
  }

  private requireRequest(requestId: string): ServiceRequest {
    const request = this.requests.get(requestId);

    if (!request) {
      throw new Error(`Service request not found: ${requestId}`);
    }

    return request;
  }

  private priorityRank(priority: ServicePriority): number {
    const ranks: Record<ServicePriority, number> = {
      LOW: 1,
      NORMAL: 2,
      HIGH: 3,
      URGENT: 4
    };

    return ranks[priority];
  }

  private recordEvent(
    requestId: string,
    action: string,
    actorId: string
  ): void {
    const eventData = {
      id: randomUUID(),
      serviceRequestId: requestId,
      action,
      actorId,
      timestamp: new Date().toISOString(),
      previousHash: this.lastHash
    };

    const event: ServiceEvent = {
      ...eventData,
      hash: this.hash(eventData)
    };

    this.events.push(event);
    this.lastHash = event.hash;
  }

  private hash(data: object): string {
    return createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");
  }

  private clone(request: ServiceRequest): ServiceRequest {
    return { ...request };
  }
}
