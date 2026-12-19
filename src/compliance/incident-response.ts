
import { createHash, randomUUID } from "node:crypto";

export type IncidentCategory =
  | "SECURITY"
  | "PRIVACY"
  | "DATA_BREACH"
  | "OPERATIONAL"
  | "FINANCIAL"
  | "GOVERNANCE"
  | "COMPLIANCE"
  | "SERVICE_INTERRUPTION";

export type IncidentSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type IncidentStatus =
  | "OPEN"
  | "TRIAGED"
  | "INVESTIGATING"
  | "CONTAINMENT"
  | "RECOVERY"
  | "RESOLVED"
  | "CLOSED";

export interface IncidentEvidence {
  reference: string;
  description: string;
  recordedAt: string;
  recordedBy: string;
  integrityHash: string;
}

export interface Incident {
  id: string;
  title: string;
  description: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  reportedBy: string;
  assignedTo?: string;
  affectedSystems: string[];
  detectedAt: string;
  updatedAt: string;
  resolvedAt?: string;
  evidence: IncidentEvidence[];
  responseActions: string[];
  escalationRequired: boolean;
}

export interface IncidentAuthorization {
  actorId: string;
  authorizationReference: string;
  cryptographicallyVerified: boolean;
}

export interface IncidentEvent {
  id: string;
  incidentId: string;
  action: string;
  actorId: string;
  timestamp: string;
  eventHash: string;
}

const SEVERITY_RANK: Record<IncidentSeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4
};

const ALLOWED_TRANSITIONS: Record<
  IncidentStatus,
  IncidentStatus[]
> = {
  OPEN: ["TRIAGED"],
  TRIAGED: ["INVESTIGATING", "CONTAINMENT"],
  INVESTIGATING: ["CONTAINMENT", "RECOVERY"],
  CONTAINMENT: ["INVESTIGATING", "RECOVERY"],
  RECOVERY: ["INVESTIGATING", "RESOLVED"],
  RESOLVED: ["CLOSED", "INVESTIGATING"],
  CLOSED: []
};

export class IncidentResponseManager {
  private readonly incidents = new Map<string, Incident>();
  private readonly events: IncidentEvent[] = [];

  registerIncident(input: {
    title: string;
    description: string;
    category: IncidentCategory;
    severity: IncidentSeverity;
    reportedBy: string;
    affectedSystems?: string[];
  }): Incident {
    if (
      !input.title.trim() ||
      !input.description.trim() ||
      !input.reportedBy.trim()
    ) {
      throw new Error("Incident title, description, and reporter are required.");
    }

    const incident: Incident = {
      id: randomUUID(),
      title: input.title.trim(),
      description: input.description.trim(),
      category: input.category,
      severity: input.severity,
      status: "OPEN",
      reportedBy: input.reportedBy,
      affectedSystems: [...new Set(input.affectedSystems ?? [])],
      detectedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      evidence: [],
      responseActions: [],
      escalationRequired:
        input.severity === "HIGH" ||
        input.severity === "CRITICAL"
    };

    this.incidents.set(incident.id, incident);

    this.recordEvent(
      incident.id,
      "INCIDENT_REGISTERED",
      input.reportedBy
    );

    if (incident.escalationRequired) {
      this.recordEvent(
        incident.id,
        "AUTOMATIC_ESCALATION_FLAGGED",
        "SYSTEM"
      );
    }

    return this.copyIncident(incident);
  }

  triageIncident(
    incidentId: string,
    severity: IncidentSeverity,
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    const incident = this.requireIncident(incidentId);

    if (incident.status !== "OPEN") {
      throw new Error("Only open incidents can be triaged.");
    }

    incident.severity = severity;
    incident.escalationRequired =
      severity === "HIGH" || severity === "CRITICAL";

    this.transition(
      incident,
      "TRIAGED",
      authorization.actorId
    );

    return this.copyIncident(incident);
  }

  assignIncident(
    incidentId: string,
    assignee: string,
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    if (!assignee.trim()) {
      throw new Error("An incident assignee is required.");
    }

    const incident = this.requireIncident(incidentId);

    if (
      incident.status === "CLOSED" ||
      incident.status === "RESOLVED"
    ) {
      throw new Error("Resolved or closed incidents cannot be assigned.");
    }

    incident.assignedTo = assignee;
    incident.updatedAt = new Date().toISOString();

    this.recordEvent(
      incidentId,
      "INCIDENT_ASSIGNED",
      authorization.actorId
    );

    return this.copyIncident(incident);
  }

  updateStatus(
    incidentId: string,
    nextStatus: IncidentStatus,
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    const incident = this.requireIncident(incidentId);

    this.transition(
      incident,
      nextStatus,
      authorization.actorId
    );

    return this.copyIncident(incident);
  }

  addResponseAction(
    incidentId: string,
    action: string,
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    if (!action.trim()) {
      throw new Error("Response action cannot be empty.");
    }

    const incident = this.requireIncident(incidentId);

    if (incident.status === "CLOSED") {
      throw new Error("Closed incidents cannot be modified.");
    }

    incident.responseActions.push(action.trim());
    incident.updatedAt = new Date().toISOString();

    this.recordEvent(
      incidentId,
      "RESPONSE_ACTION_RECORDED",
      authorization.actorId
    );

    return this.copyIncident(incident);
  }

  addEvidence(
    incidentId: string,
    input: {
      reference: string;
      description: string;
    },
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    if (
      !input.reference.trim() ||
      !input.description.trim()
    ) {
      throw new Error("Evidence reference and description are required.");
    }

    const incident = this.requireIncident(incidentId);

    if (incident.status === "CLOSED") {
      throw new Error("Evidence cannot be added to a closed incident.");
    }

    const evidenceData = {
      reference: input.reference,
      description: input.description,
      recordedAt: new Date().toISOString(),
      recordedBy: authorization.actorId
    };

    const evidence: IncidentEvidence = {
      ...evidenceData,
      integrityHash: createHash("sha256")
        .update(JSON.stringify(evidenceData))
        .digest("hex")
    };

    incident.evidence.push(evidence);
    incident.updatedAt = new Date().toISOString();

    this.recordEvent(
      incidentId,
      "EVIDENCE_RECORDED",
      authorization.actorId
    );

    return this.copyIncident(incident);
  }

  resolveIncident(
    incidentId: string,
    resolutionSummary: string,
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    if (!resolutionSummary.trim()) {
      throw new Error("A resolution summary is required.");
    }

    const incident = this.requireIncident(incidentId);

    if (
      incident.status !== "RECOVERY" &&
      incident.status !== "INVESTIGATING"
    ) {
      throw new Error(
        "Incident must be under investigation or recovery before resolution."
      );
    }

    incident.responseActions.push(
      `Resolution: ${resolutionSummary.trim()}`
    );

    this.transition(
      incident,
      "RESOLVED",
      authorization.actorId
    );

    incident.resolvedAt = new Date().toISOString();

    return this.copyIncident(incident);
  }

  closeIncident(
    incidentId: string,
    authorization: IncidentAuthorization
  ): Incident {
    this.requireAuthorization(authorization);

    const incident = this.requireIncident(incidentId);

    if (incident.status !== "RESOLVED") {
      throw new Error("Only resolved incidents can be closed.");
    }

    this.transition(
      incident,
      "CLOSED",
      authorization.actorId
    );

    return this.copyIncident(incident);
  }

  getIncident(incidentId: string): Incident {
    return this.copyIncident(
      this.requireIncident(incidentId)
    );
  }

  getAllIncidents(): Incident[] {
    return [...this.incidents.values()]
      .sort((a, b) => {
        const severityDifference =
          SEVERITY_RANK[b.severity] -
          SEVERITY_RANK[a.severity];

        return severityDifference ||
          Date.parse(b.detectedAt) - Date.parse(a.detectedAt);
      })
      .map((incident) => this.copyIncident(incident));
  }

  getOpenIncidents(): Incident[] {
    return this.getAllIncidents().filter(
      (incident) =>
        incident.status !== "CLOSED" &&
        incident.status !== "RESOLVED"
    );
  }

  getEscalationQueue(): Incident[] {
    return this.getOpenIncidents().filter(
      (incident) => incident.escalationRequired
    );
  }

  getEvents(incidentId?: string): IncidentEvent[] {
    return this.events
      .filter(
        (event) =>
          !incidentId || event.incidentId === incidentId
      )
      .map((event) => ({ ...event }));
  }

  private transition(
    incident: Incident,
    nextStatus: IncidentStatus,
    actorId: string
  ): void {
    const allowed = ALLOWED_TRANSITIONS[incident.status];

    if (!allowed.includes(nextStatus)) {
      throw new Error(
        `Invalid incident transition: ${incident.status} -> ${nextStatus}`
      );
    }

    const previousStatus = incident.status;

    incident.status = nextStatus;
    incident.updatedAt = new Date().toISOString();

    this.recordEvent(
      incident.id,
      `STATUS_CHANGED:${previousStatus}->${nextStatus}`,
      actorId
    );
  }

  private requireAuthorization(
    authorization: IncidentAuthorization
  ): void {
    if (
      !authorization.actorId?.trim() ||
      !authorization.authorizationReference?.trim() ||
      !authorization.cryptographicallyVerified
    ) {
      throw new Error("Verified incident-response authorization is required.");
    }
  }

  private requireIncident(incidentId: string): Incident {
    const incident = this.incidents.get(incidentId);

    if (!incident) {
      throw new Error(`Incident not found: ${incidentId}`);
    }

    return incident;
  }

  private copyIncident(incident: Incident): Incident {
    return {
      ...incident,
      affectedSystems: [...incident.affectedSystems],
      evidence: incident.evidence.map((item) => ({ ...item })),
      responseActions: [...incident.responseActions]
    };
  }

  private recordEvent(
    incidentId: string,
    action: string,
    actorId: string
  ): void {
    const eventData = {
      id: randomUUID(),
      incidentId,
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
