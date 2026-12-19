
import { randomUUID } from "node:crypto";

export type DataClassification =
  | "PUBLIC"
  | "INTERNAL"
  | "CONFIDENTIAL"
  | "RESTRICTED"
  | "PHI";

export type PrivacyAction =
  | "READ"
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "EXPORT"
  | "DISCLOSE";

export type PrivacyDecision =
  | "ALLOW"
  | "DENY"
  | "HUMAN_REVIEW_REQUIRED";

export type PrivacyIncidentSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface PrivacySubject {
  actorId: string;
  roles: string[];
  departments: string[];
  authenticated: boolean;
  trainingVerified: boolean;
}

export interface PrivacyResource {
  resourceId: string;
  classification: DataClassification;
  ownerDepartment: string;
  containsPersonalData: boolean;
  containsPHI: boolean;
  permittedRoles: string[];
  permittedActions: PrivacyAction[];
}

export interface PrivacyAccessRequest {
  subject: PrivacySubject;
  resource: PrivacyResource;
  action: PrivacyAction;
  purpose: string;
  minimumNecessaryConfirmed: boolean;
}

export interface PrivacyAccessDecision {
  decision: PrivacyDecision;
  requestId: string;
  reasons: string[];
  evaluatedAt: string;
}

export interface PrivacyIncident {
  incidentId: string;
  reportedBy: string;
  description: string;
  severity: PrivacyIncidentSeverity;
  resourceReference?: string;
  status: "OPEN" | "UNDER_REVIEW" | "RESOLVED";
  createdAt: string;
}

export interface PrivacyControlConfig {
  enabled: boolean;
  requireAuthentication: boolean;
  requireTrainingForConfidentialData: boolean;
  requireHumanReviewForPHI: boolean;
  requirePurpose: boolean;
  denyUnknownClassifications: boolean;
}

const DEFAULT_CONFIG: PrivacyControlConfig = {
  enabled: true,
  requireAuthentication: true,
  requireTrainingForConfidentialData: true,
  requireHumanReviewForPHI: true,
  requirePurpose: true,
  denyUnknownClassifications: true
};

export class PrivacyControls {
  private readonly config: PrivacyControlConfig;

  private readonly incidents = new Map<
    string,
    PrivacyIncident
  >();

  constructor(
    config: Partial<PrivacyControlConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  evaluateAccess(
    request: PrivacyAccessRequest
  ): PrivacyAccessDecision {
    const reasons: string[] = [];

    const result = (
      decision: PrivacyDecision
    ): PrivacyAccessDecision => ({
      decision,
      requestId: randomUUID(),
      reasons,
      evaluatedAt: new Date().toISOString()
    });

    if (!this.config.enabled) {
      reasons.push("Privacy controls are disabled.");
      return result("DENY");
    }

    const { subject, resource, action } = request;

    if (
      this.config.requireAuthentication &&
      !subject.authenticated
    ) {
      reasons.push("Authenticated identity is required.");
      return result("DENY");
    }

    if (!subject.actorId.trim()) {
      reasons.push("Actor identity is missing.");
      return result("DENY");
    }

    if (
      this.config.requirePurpose &&
      !request.purpose.trim()
    ) {
      reasons.push("A documented access purpose is required.");
      return result("DENY");
    }

    const classifications: DataClassification[] = [
      "PUBLIC",
      "INTERNAL",
      "CONFIDENTIAL",
      "RESTRICTED",
      "PHI"
    ];

    if (
      this.config.denyUnknownClassifications &&
      !classifications.includes(resource.classification)
    ) {
      reasons.push("Unknown data classification.");
      return result("DENY");
    }

    if (
      resource.containsPHI &&
      resource.classification !== "PHI"
    ) {
      reasons.push(
        "Resource classification conflicts with its PHI designation."
      );
      return result("DENY");
    }

    if (
      !resource.permittedActions.includes(action)
    ) {
      reasons.push("Requested action is not permitted.");
      return result("DENY");
    }

    if (
      resource.permittedRoles.length > 0 &&
      !subject.roles.some((role) =>
        resource.permittedRoles.includes(role)
      )
    ) {
      reasons.push("Actor role is not authorized for this resource.");
      return result("DENY");
    }

    if (
      subject.departments.length > 0 &&
      !subject.departments.includes(resource.ownerDepartment)
    ) {
      reasons.push(
        "Actor is outside the resource-owning department."
      );
      return result("DENY");
    }

    if (
      this.config.requireTrainingForConfidentialData &&
      ["CONFIDENTIAL", "RESTRICTED", "PHI"].includes(
        resource.classification
      ) &&
      !subject.trainingVerified
    ) {
      reasons.push(
        "Verified privacy and security training is required."
      );
      return result("DENY");
    }

    if (
      (resource.containsPersonalData || resource.containsPHI) &&
      !request.minimumNecessaryConfirmed
    ) {
      reasons.push(
        "Minimum-necessary access has not been confirmed."
      );
      return result("DENY");
    }

    if (
      resource.containsPHI &&
      this.config.requireHumanReviewForPHI
    ) {
      reasons.push(
        "PHI access requires a separate verified human review."
      );
      return result("HUMAN_REVIEW_REQUIRED");
    }

    if (
      resource.classification === "RESTRICTED" &&
      action === "EXPORT"
    ) {
      reasons.push(
        "Export of restricted information requires human review."
      );
      return result("HUMAN_REVIEW_REQUIRED");
    }

    reasons.push(
      "Configured privacy checks passed. Downstream authorization and audit logging remain required."
    );

    return result("ALLOW");
  }

  reportIncident(
    reportedBy: string,
    description: string,
    severity: PrivacyIncidentSeverity,
    resourceReference?: string
  ): PrivacyIncident {
    if (!reportedBy.trim() || !description.trim()) {
      throw new Error(
        "Reporter identity and incident description are required."
      );
    }

    const incident: PrivacyIncident = {
      incidentId: randomUUID(),
      reportedBy,
      description,
      severity,
      resourceReference,
      status: "OPEN",
      createdAt: new Date().toISOString()
    };

    this.incidents.set(incident.incidentId, incident);

    return { ...incident };
  }

  updateIncidentStatus(
    incidentId: string,
    status: PrivacyIncident["status"]
  ): PrivacyIncident {
    const incident = this.incidents.get(incidentId);

    if (!incident) {
      throw new Error("Privacy incident not found.");
    }

    const allowedTransitions: Record<
      PrivacyIncident["status"],
      PrivacyIncident["status"][]
    > = {
      OPEN: ["UNDER_REVIEW"],
      UNDER_REVIEW: ["RESOLVED"],
      RESOLVED: []
    };

    if (!allowedTransitions[incident.status].includes(status)) {
      throw new Error(
        `Invalid privacy incident transition: ${incident.status} -> ${status}`
      );
    }

    incident.status = status;

    return { ...incident };
  }

  getIncident(
    incidentId: string
  ): PrivacyIncident | undefined {
    const incident = this.incidents.get(incidentId);
    return incident ? { ...incident } : undefined;
  }

  listOpenIncidents(): PrivacyIncident[] {
    return [...this.incidents.values()]
      .filter((incident) => incident.status !== "RESOLVED")
      .sort((a, b) => {
        const order: Record<PrivacyIncidentSeverity, number> = {
          CRITICAL: 4,
          HIGH: 3,
          MEDIUM: 2,
          LOW: 1
        };

        return order[b.severity] - order[a.severity];
      })
      .map((incident) => ({ ...incident }));
  }
}
