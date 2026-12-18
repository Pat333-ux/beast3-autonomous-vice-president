import { randomUUID } from "node:crypto";

export type IncidentSeverity =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW";

export type IncidentStatus =
  | "OPEN"
  | "INVESTIGATING"
  | "CONTAINED"
  | "RESOLVED"
  | "CLOSED";

export type IncidentCategory =
  | "SECURITY"
  | "OPERATIONAL"
  | "COMPLIANCE"
  | "FINANCIAL"
  | "TECHNICAL"
  | "PROGRAM"
  | "OTHER";

export interface IncidentInput {
  title: string;
  description: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  reportedBy: string;
  affectedSystem?: string;
  requiresExecutiveReview: boolean;
}

export interface IncidentRecord {
  id: string;
  title: string;
  description: string;
  category: IncidentCategory;
  severity: IncidentSeverity;
  status: IncidentStatus;
  reportedBy: string;
  affectedSystem?: string;
  requiresExecutiveReview: boolean;
  assignedTo?: string;
  createdAt: string;
  updatedAt: string;
  resolutionNotes?: string;
  timeline: IncidentTimelineEntry[];
}

export interface IncidentTimelineEntry {
  timestamp: string;
  action: string;
  actor: string;
  details: string;
}

export class IncidentManager {
  private incidents = new Map<string, IncidentRecord>();

  reportIncident(input: IncidentInput): IncidentRecord {
    if (!input.title.trim() || !input.description.trim()) {
      throw new Error("Incident title and description are required.");
    }

    if (!input.reportedBy.trim()) {
      throw new Error("Incident reporter is required.");
    }

    const now = new Date().toISOString();
    const id = randomUUID();

    const incident: IncidentRecord = {
      id,
      title: input.title,
      description: input.description,
      category: input.category,
      severity: input.severity,
      status: "OPEN",
      reportedBy: input.reportedBy,
      affectedSystem: input.affectedSystem,
      requiresExecutiveReview: input.requiresExecutiveReview,
      createdAt: now,
      updatedAt: now,
      timeline: [
        {
          timestamp: now,
          action: "INCIDENT_REPORTED",
          actor: input.reportedBy,
          details: "Incident entered into the incident management system."
        }
      ]
    };

    this.incidents.set(id, incident);

    return structuredClone(incident);
  }

  assignIncident(
    incidentId: string,
    assignedTo: string,
    actor: string
  ): IncidentRecord {
    const incident = this.requireIncident(incidentId);

    if (!assignedTo.trim() || !actor.trim()) {
      throw new Error("Assignee and assigning actor are required.");
    }

    incident.assignedTo = assignedTo;

    this.addTimelineEntry(
      incident,
      "INCIDENT_ASSIGNED",
      actor,
      `Incident assigned to ${assignedTo}.`
    );

    return structuredClone(incident);
  }

  updateStatus(
    incidentId: string,
    status: IncidentStatus,
    actor: string,
    details: string
  ): IncidentRecord {
    const incident = this.requireIncident(incidentId);

    if (!actor.trim() || !details.trim()) {
      throw new Error("Actor and status update details are required.");
    }

    this.validateTransition(incident.status, status);

    incident.status = status;

    this.addTimelineEntry(
      incident,
      "STATUS_CHANGED",
      actor,
      details
    );

    return structuredClone(incident);
  }

  resolveIncident(
    incidentId: string,
    resolutionNotes: string,
    actor: string
  ): IncidentRecord {
    const incident = this.requireIncident(incidentId);

    if (!resolutionNotes.trim() || !actor.trim()) {
      throw new Error("Resolution notes and actor are required.");
    }

    if (
      incident.status !== "INVESTIGATING" &&
      incident.status !== "CONTAINED"
    ) {
      throw new Error(
        "Incident must be investigated or contained before resolution."
      );
    }

    incident.status = "RESOLVED";
    incident.resolutionNotes = resolutionNotes;

    this.addTimelineEntry(
      incident,
      "INCIDENT_RESOLVED",
      actor,
      resolutionNotes
    );

    return structuredClone(incident);
  }

  closeIncident(
    incidentId: string,
    actor: string,
    closureNotes: string
  ): IncidentRecord {
    const incident = this.requireIncident(incidentId);

    if (incident.status !== "RESOLVED") {
      throw new Error("Only resolved incidents can be closed.");
    }

    if (!actor.trim() || !closureNotes.trim()) {
      throw new Error("Closure actor and notes are required.");
    }

    incident.status = "CLOSED";

    this.addTimelineEntry(
      incident,
      "INCIDENT_CLOSED",
      actor,
      closureNotes
    );

    return structuredClone(incident);
  }

  getIncident(incidentId: string): IncidentRecord | undefined {
    const incident = this.incidents.get(incidentId);

    return incident ? structuredClone(incident) : undefined;
  }

  listIncidents(): IncidentRecord[] {
    return Array.from(this.incidents.values()).map((incident) =>
      structuredClone(incident)
    );
  }

  listOpenIncidents(): IncidentRecord[] {
    return this.listIncidents().filter(
      (incident) =>
        incident.status !== "RESOLVED" &&
        incident.status !== "CLOSED"
    );
  }

  listExecutiveEscalations(): IncidentRecord[] {
    return this.listOpenIncidents().filter(
      (incident) =>
        incident.requiresExecutiveReview ||
        incident.severity === "CRITICAL"
    );
  }

  private addTimelineEntry(
    incident: IncidentRecord,
    action: string,
    actor: string,
    details: string
  ): void {
    const now = new Date().toISOString();

    incident.updatedAt = now;

    incident.timeline.push({
      timestamp: now,
      action,
      actor,
      details
    });
  }

  private validateTransition(
    current: IncidentStatus,
    next: IncidentStatus
  ): void {
    const allowedTransitions: Record<
      IncidentStatus,
      IncidentStatus[]
    > = {
      OPEN: ["INVESTIGATING"],
      INVESTIGATING: ["CONTAINED", "RESOLVED"],
      CONTAINED: ["INVESTIGATING", "RESOLVED"],
      RESOLVED: ["CLOSED"],
      CLOSED: []
    };

    if (!allowedTransitions[current].includes(next)) {
      throw new Error(
        `Invalid incident status transition: ${current} -> ${next}`
      );
    }
  }

  private requireIncident(incidentId: string): IncidentRecord {
    const incident = this.incidents.get(incidentId);

    if (!incident) {
      throw new Error(`Incident not found: ${incidentId}`);
    }

    return incident;
  }
}
