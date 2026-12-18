
export type EscalationPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "URGENT"
  | "CRITICAL";

export type EscalationStatus =
  | "OPEN"
  | "ASSIGNED"
  | "UNDER_REVIEW"
  | "RESOLVED"
  | "REJECTED"
  | "CANCELLED";

export interface EscalationRequest {
  requestId: string;
  operation: string;
  requesterId: string;
  reason: string;
  priority: EscalationPriority;
  createdAt: string;
  requiredRole: string;
  supportingReferences?: string[];
}

export interface EscalationRecord {
  escalationId: string;
  request: EscalationRequest;
  status: EscalationStatus;
  assignedTo?: string;
  resolution?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EscalationEvent {
  escalationId: string;
  event: string;
  actorId: string;
  timestamp: string;
  details: string;
}

export class HumanEscalation {
  private readonly records = new Map<
    string,
    EscalationRecord
  >();

  private readonly events: EscalationEvent[] = [];

  create(
    request: EscalationRequest
  ): EscalationRecord {
    if (
      !request.requestId ||
      !request.requesterId ||
      !request.operation.trim() ||
      !request.reason.trim() ||
      !request.requiredRole.trim()
    ) {
      throw new Error(
        "Escalation request is missing required information."
      );
    }

    if (
      !Number.isFinite(Date.parse(request.createdAt))
    ) {
      throw new Error("Invalid escalation creation timestamp.");
    }

    const escalationId =
      `ESC-${request.requestId}`;

    if (this.records.has(escalationId)) {
      throw new Error(
        "An escalation already exists for this request."
      );
    }

    const now = new Date().toISOString();

    const record: EscalationRecord = {
      escalationId,
      request: {
        ...request,
        supportingReferences: [
          ...(request.supportingReferences ?? [])
        ]
      },
      status: "OPEN",
      createdAt: now,
      updatedAt: now
    };

    this.records.set(escalationId, record);

    this.recordEvent(
      escalationId,
      "ESCALATION_CREATED",
      request.requesterId,
      request.reason
    );

    return this.copy(record);
  }

  assign(
    escalationId: string,
    assignedTo: string,
    actorId: string
  ): EscalationRecord {
    const record = this.getRequired(escalationId);

    if (!assignedTo.trim() || !actorId.trim()) {
      throw new Error(
        "Assignee and assigning actor are required."
      );
    }

    if (
      record.status !== "OPEN" &&
      record.status !== "ASSIGNED"
    ) {
      throw new Error(
        "Escalation cannot be assigned in its current state."
      );
    }

    record.assignedTo = assignedTo;
    record.status = "ASSIGNED";
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      escalationId,
      "ESCALATION_ASSIGNED",
      actorId,
      `Assigned to ${assignedTo}`
    );

    return this.copy(record);
  }

  beginReview(
    escalationId: string,
    reviewerId: string
  ): EscalationRecord {
    const record = this.getRequired(escalationId);

    if (
      record.status !== "ASSIGNED" ||
      record.assignedTo !== reviewerId
    ) {
      throw new Error(
        "Only the assigned reviewer may begin this review."
      );
    }

    record.status = "UNDER_REVIEW";
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      escalationId,
      "REVIEW_STARTED",
      reviewerId,
      "Human review started."
    );

    return this.copy(record);
  }

  resolve(
    escalationId: string,
    reviewerId: string,
    resolution: string,
    authorizationReference: string
  ): EscalationRecord {
    const record = this.getRequired(escalationId);

    if (
      record.status !== "UNDER_REVIEW" ||
      record.assignedTo !== reviewerId
    ) {
      throw new Error(
        "Only the assigned reviewer may resolve this escalation."
      );
    }

    if (
      !resolution.trim() ||
      !authorizationReference.trim()
    ) {
      throw new Error(
        "Resolution and authorization reference are required."
      );
    }

    record.status = "RESOLVED";
    record.resolution = resolution;
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      escalationId,
      "ESCALATION_RESOLVED",
      reviewerId,
      `Authorization reference: ${authorizationReference}`
    );

    return this.copy(record);
  }

  reject(
    escalationId: string,
    reviewerId: string,
    reason: string
  ): EscalationRecord {
    const record = this.getRequired(escalationId);

    if (
      record.status !== "UNDER_REVIEW" ||
      record.assignedTo !== reviewerId
    ) {
      throw new Error(
        "Only the assigned reviewer may reject this escalation."
      );
    }

    if (!reason.trim()) {
      throw new Error("A rejection reason is required.");
    }

    record.status = "REJECTED";
    record.resolution = reason;
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      escalationId,
      "ESCALATION_REJECTED",
      reviewerId,
      reason
    );

    return this.copy(record);
  }

  cancel(
    escalationId: string,
    actorId: string,
    reason: string
  ): EscalationRecord {
    const record = this.getRequired(escalationId);

    if (
      record.status === "RESOLVED" ||
      record.status === "REJECTED" ||
      record.status === "CANCELLED"
    ) {
      throw new Error(
        "A completed escalation cannot be cancelled."
      );
    }

    if (!actorId.trim() || !reason.trim()) {
      throw new Error(
        "Actor and cancellation reason are required."
      );
    }

    record.status = "CANCELLED";
    record.resolution = reason;
    record.updatedAt = new Date().toISOString();

    this.recordEvent(
      escalationId,
      "ESCALATION_CANCELLED",
      actorId,
      reason
    );

    return this.copy(record);
  }

  get(escalationId: string): EscalationRecord | undefined {
    const record = this.records.get(escalationId);

    return record ? this.copy(record) : undefined;
  }

  listOpen(): EscalationRecord[] {
    return [...this.records.values()]
      .filter(record =>
        ![
          "RESOLVED",
          "REJECTED",
          "CANCELLED"
        ].includes(record.status)
      )
      .sort((a, b) =>
        this.priorityScore(b.request.priority) -
        this.priorityScore(a.request.priority)
      )
      .map(record => this.copy(record));
  }

  getEvents(): EscalationEvent[] {
    return this.events.map(event => ({ ...event }));
  }

  private getRequired(
    escalationId: string
  ): EscalationRecord {
    const record = this.records.get(escalationId);

    if (!record) {
      throw new Error(
        `Escalation not found: ${escalationId}`
      );
    }

    return record;
  }

  private recordEvent(
    escalationId: string,
    event: string,
    actorId: string,
    details: string
  ): void {
    this.events.push({
      escalationId,
      event,
      actorId,
      timestamp: new Date().toISOString(),
      details
    });
  }

  private priorityScore(
    priority: EscalationPriority
  ): number {
    const scores: Record<EscalationPriority, number> = {
      LOW: 1,
      NORMAL: 2,
      HIGH: 3,
      URGENT: 4,
      CRITICAL: 5
    };

    return scores[priority];
  }

  private copy(
    record: EscalationRecord
  ): EscalationRecord {
    return {
      ...record,
      request: {
        ...record.request,
        supportingReferences: [
          ...(record.request.supportingReferences ?? [])
        ]
      }
    };
  }
}
