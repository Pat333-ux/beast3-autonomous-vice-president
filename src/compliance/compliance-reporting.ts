
import { createHash, randomUUID } from "node:crypto";

export type ComplianceDomain =
  | "PRIVACY"
  | "HIPAA"
  | "ACCESS_CONTROL"
  | "DATA_RETENTION"
  | "SECURITY"
  | "FINANCIAL"
  | "GOVERNANCE"
  | "OPERATIONS";

export type ComplianceStatus =
  | "COMPLIANT"
  | "PARTIALLY_COMPLIANT"
  | "NON_COMPLIANT"
  | "NOT_ASSESSED"
  | "NOT_APPLICABLE";

export type FindingSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type FindingStatus =
  | "OPEN"
  | "REMEDIATION_IN_PROGRESS"
  | "REMEDIATION_REVIEW"
  | "RESOLVED"
  | "ACCEPTED_RISK";

export interface ComplianceControl {
  id: string;
  domain: ComplianceDomain;
  name: string;
  description: string;
  owner: string;
  status: ComplianceStatus;
  evidenceReferences: string[];
  lastReviewedAt?: string;
  nextReviewAt?: string;
  enabled: boolean;
}

export interface ComplianceFinding {
  id: string;
  controlId: string;
  title: string;
  description: string;
  severity: FindingSeverity;
  status: FindingStatus;
  identifiedBy: string;
  identifiedAt: string;
  assignedTo?: string;
  dueAt?: string;
  resolutionSummary?: string;
}

export interface CorrectiveAction {
  id: string;
  findingId: string;
  description: string;
  assignedTo: string;
  dueAt: string;
  completedAt?: string;
  verifiedAt?: string;
  status: "OPEN" | "COMPLETED" | "VERIFIED";
}

export interface ComplianceAuthorization {
  actorId: string;
  authorizationReference: string;
  cryptographicallyVerified: boolean;
  humanApprovalVerified?: boolean;
}

export interface ComplianceEvent {
  id: string;
  entityId: string;
  action: string;
  actorId: string;
  timestamp: string;
  eventHash: string;
}

export interface ComplianceReport {
  id: string;
  generatedAt: string;
  generatedBy: string;
  controlsAssessed: number;
  compliantControls: number;
  partiallyCompliantControls: number;
  nonCompliantControls: number;
  unassessedControls: number;
  openFindings: number;
  criticalFindings: number;
  overdueActions: number;
  controlResults: Array<{
    controlId: string;
    domain: ComplianceDomain;
    status: ComplianceStatus;
  }>;
  reportHash: string;
}

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4
};

export class ComplianceReportingManager {
  private readonly controls = new Map<string, ComplianceControl>();
  private readonly findings = new Map<string, ComplianceFinding>();
  private readonly correctiveActions = new Map<string, CorrectiveAction>();
  private readonly events: ComplianceEvent[] = [];

  registerControl(
    input: Omit<ComplianceControl, "id" | "status" | "evidenceReferences">
      & { id?: string }
  ): ComplianceControl {
    if (
      !input.name.trim() ||
      !input.description.trim() ||
      !input.owner.trim()
    ) {
      throw new Error("Control name, description, and owner are required.");
    }

    const id = input.id ?? randomUUID();

    if (this.controls.has(id)) {
      throw new Error(`Compliance control already exists: ${id}`);
    }

    const control: ComplianceControl = {
      id,
      domain: input.domain,
      name: input.name,
      description: input.description,
      owner: input.owner,
      status: "NOT_ASSESSED",
      evidenceReferences: [],
      lastReviewedAt: undefined,
      nextReviewAt: input.nextReviewAt,
      enabled: input.enabled
    };

    this.controls.set(id, control);
    this.recordEvent(id, "CONTROL_REGISTERED", input.owner);

    return this.copyControl(control);
  }

  assessControl(
    controlId: string,
    status: ComplianceStatus,
    evidenceReferences: string[],
    authorization: ComplianceAuthorization
  ): ComplianceControl {
    this.requireAuthorization(authorization);

    const control = this.requireControl(controlId);

    if (!control.enabled) {
      throw new Error("Disabled compliance controls cannot be assessed.");
    }

    if (
      (status === "COMPLIANT" ||
        status === "PARTIALLY_COMPLIANT") &&
      evidenceReferences.length === 0
    ) {
      throw new Error(
        "Evidence references are required for a positive compliance assessment."
      );
    }

    if (evidenceReferences.some((item) => !item.trim())) {
      throw new Error("Evidence references cannot be empty.");
    }

    control.status = status;
    control.evidenceReferences = [...new Set(evidenceReferences)];
    control.lastReviewedAt = new Date().toISOString();

    this.recordEvent(
      controlId,
      `CONTROL_ASSESSED:${status}`,
      authorization.actorId
    );

    return this.copyControl(control);
  }

  createFinding(
    input: {
      controlId: string;
      title: string;
      description: string;
      severity: FindingSeverity;
      identifiedBy: string;
      assignedTo?: string;
      dueAt?: string;
    },
    authorization: ComplianceAuthorization
  ): ComplianceFinding {
    this.requireAuthorization(authorization);

    const control = this.requireControl(input.controlId);

    if (
      !input.title.trim() ||
      !input.description.trim() ||
      !input.identifiedBy.trim()
    ) {
      throw new Error("Finding details are incomplete.");
    }

    if (
      input.dueAt &&
      Number.isNaN(Date.parse(input.dueAt))
    ) {
      throw new Error("Finding due date is invalid.");
    }

    const finding: ComplianceFinding = {
      id: randomUUID(),
      controlId: control.id,
      title: input.title,
      description: input.description,
      severity: input.severity,
      status: "OPEN",
      identifiedBy: input.identifiedBy,
      identifiedAt: new Date().toISOString(),
      assignedTo: input.assignedTo,
      dueAt: input.dueAt
    };

    this.findings.set(finding.id, finding);

    if (
      finding.severity === "HIGH" ||
      finding.severity === "CRITICAL"
    ) {
      control.status = "NON_COMPLIANT";
    } else if (control.status === "COMPLIANT") {
      control.status = "PARTIALLY_COMPLIANT";
    }

    this.recordEvent(
      finding.id,
      `FINDING_CREATED:${finding.severity}`,
      authorization.actorId
    );

    return { ...finding };
  }

  assignFinding(
    findingId: string,
    assignee: string,
    authorization: ComplianceAuthorization
  ): ComplianceFinding {
    this.requireAuthorization(authorization);

    if (!assignee.trim()) {
      throw new Error("Finding assignee is required.");
    }

    const finding = this.requireFinding(findingId);

    if (
      finding.status === "RESOLVED" ||
      finding.status === "ACCEPTED_RISK"
    ) {
      throw new Error("Finalized findings cannot be reassigned.");
    }

    finding.assignedTo = assignee;

    this.recordEvent(
      findingId,
      "FINDING_ASSIGNED",
      authorization.actorId
    );

    return { ...finding };
  }

  createCorrectiveAction(
    input: {
      findingId: string;
      description: string;
      assignedTo: string;
      dueAt: string;
    },
    authorization: ComplianceAuthorization
  ): CorrectiveAction {
    this.requireAuthorization(authorization);

    const finding = this.requireFinding(input.findingId);

    if (
      finding.status === "RESOLVED" ||
      finding.status === "ACCEPTED_RISK"
    ) {
      throw new Error("Cannot add actions to a finalized finding.");
    }

    if (
      !input.description.trim() ||
      !input.assignedTo.trim() ||
      Number.isNaN(Date.parse(input.dueAt))
    ) {
      throw new Error("Corrective action details are invalid.");
    }

    const action: CorrectiveAction = {
      id: randomUUID(),
      findingId: finding.id,
      description: input.description,
      assignedTo: input.assignedTo,
      dueAt: input.dueAt,
      status: "OPEN"
    };

    this.correctiveActions.set(action.id, action);
    finding.status = "REMEDIATION_IN_PROGRESS";

    this.recordEvent(
      action.id,
      "CORRECTIVE_ACTION_CREATED",
      authorization.actorId
    );

    return { ...action };
  }

  completeCorrectiveAction(
    actionId: string,
    authorization: ComplianceAuthorization
  ): CorrectiveAction {
    this.requireAuthorization(authorization);

    const action = this.requireAction(actionId);

    if (action.status !== "OPEN") {
      throw new Error("Only open corrective actions can be completed.");
    }

    action.status = "COMPLETED";
    action.completedAt = new Date().toISOString();

    this.recordEvent(
      actionId,
      "CORRECTIVE_ACTION_COMPLETED",
      authorization.actorId
    );

    return { ...action };
  }

  verifyCorrectiveAction(
    actionId: string,
    authorization: ComplianceAuthorization
  ): CorrectiveAction {
    this.requireAuthorization(authorization);

    const action = this.requireAction(actionId);

    if (action.status !== "COMPLETED") {
      throw new Error("Corrective action must be completed before verification.");
    }

    if (
      action.assignedTo === authorization.actorId
    ) {
      throw new Error(
        "Corrective action owner cannot independently verify their own work."
      );
    }

    action.status = "VERIFIED";
    action.verifiedAt = new Date().toISOString();

    const relatedActions = [...this.correctiveActions.values()].filter(
      (item) => item.findingId === action.findingId
    );

    if (relatedActions.every((item) => item.status === "VERIFIED")) {
      const finding = this.requireFinding(action.findingId);
      finding.status = "REMEDIATION_REVIEW";
    }

    this.recordEvent(
      actionId,
      "CORRECTIVE_ACTION_VERIFIED",
      authorization.actorId
    );

    return { ...action };
  }

  resolveFinding(
    findingId: string,
    resolutionSummary: string,
    authorization: ComplianceAuthorization
  ): ComplianceFinding {
    this.requireAuthorization(authorization);

    const finding = this.requireFinding(findingId);

    if (!resolutionSummary.trim()) {
      throw new Error("Resolution summary is required.");
    }

    const actions = [...this.correctiveActions.values()].filter(
      (action) => action.findingId === findingId
    );

    if (
      actions.length === 0 ||
      actions.some((action) => action.status !== "VERIFIED")
    ) {
      throw new Error(
        "All corrective actions must be independently verified before resolution."
      );
    }

    finding.status = "RESOLVED";
    finding.resolutionSummary = resolutionSummary;

    this.recordEvent(
      findingId,
      "FINDING_RESOLVED",
      authorization.actorId
    );

    return { ...finding };
  }

  acceptRisk(
    findingId: string,
    reason: string,
    authorization: ComplianceAuthorization
  ): ComplianceFinding {
    this.requireAuthorization(authorization);

    if (!authorization.humanApprovalVerified) {
      throw new Error("Verified human approval is required to accept risk.");
    }

    const finding = this.requireFinding(findingId);

    if (!reason.trim()) {
      throw new Error("Risk acceptance reason is required.");
    }

    finding.status = "ACCEPTED_RISK";
    finding.resolutionSummary = `Accepted risk: ${reason}`;

    this.recordEvent(
      findingId,
      "RISK_ACCEPTED_WITH_HUMAN_APPROVAL",
      authorization.actorId
    );

    return { ...finding };
  }

  generateReport(
    authorization: ComplianceAuthorization,
    now = new Date()
  ): ComplianceReport {
    this.requireAuthorization(authorization);

    const controls = [...this.controls.values()];
    const findings = [...this.findings.values()];
    const actions = [...this.correctiveActions.values()];

    const openFindings = findings.filter(
      (finding) =>
        finding.status !== "RESOLVED" &&
        finding.status !== "ACCEPTED_RISK"
    );

    const reportData = {
      id: randomUUID(),
      generatedAt: now.toISOString(),
      generatedBy: authorization.actorId,
      controlsAssessed: controls.filter(
        (control) => control.status !== "NOT_ASSESSED"
      ).length,
      compliantControls: controls.filter(
        (control) => control.status === "COMPLIANT"
      ).length,
      partiallyCompliantControls: controls.filter(
        (control) => control.status === "PARTIALLY_COMPLIANT"
      ).length,
      nonCompliantControls: controls.filter(
        (control) => control.status === "NON_COMPLIANT"
      ).length,
      unassessedControls: controls.filter(
        (control) => control.status === "NOT_ASSESSED"
      ).length,
      openFindings: openFindings.length,
      criticalFindings: openFindings.filter(
        (finding) => finding.severity === "CRITICAL"
      ).length,
      overdueActions: actions.filter(
        (action) =>
          action.status !== "VERIFIED" &&
          Date.parse(action.dueAt) < now.getTime()
      ).length,
      controlResults: controls.map((control) => ({
        controlId: control.id,
        domain: control.domain,
        status: control.status
      }))
    };

    const report: ComplianceReport = {
      ...reportData,
      reportHash: createHash("sha256")
        .update(JSON.stringify(reportData))
        .digest("hex")
    };

    this.recordEvent(
      report.id,
      "COMPLIANCE_REPORT_GENERATED",
      authorization.actorId
    );

    return report;
  }

  getFindings(): ComplianceFinding[] {
    return [...this.findings.values()]
      .sort(
        (a, b) =>
          SEVERITY_RANK[b.severity] -
          SEVERITY_RANK[a.severity] ||
          Date.parse(a.identifiedAt) - Date.parse(b.identifiedAt)
      )
      .map((finding) => ({ ...finding }));
  }

  getControls(): ComplianceControl[] {
    return [...this.controls.values()].map(
      (control) => this.copyControl(control)
    );
  }

  getCorrectiveActions(): CorrectiveAction[] {
    return [...this.correctiveActions.values()].map(
      (action) => ({ ...action })
    );
  }

  getEvents(): ComplianceEvent[] {
    return this.events.map((event) => ({ ...event }));
  }

  private requireAuthorization(
    authorization: ComplianceAuthorization
  ): void {
    if (
      !authorization.actorId?.trim() ||
      !authorization.authorizationReference?.trim() ||
      !authorization.cryptographicallyVerified
    ) {
      throw new Error("Verified compliance authorization is required.");
    }
  }

  private requireControl(controlId: string): ComplianceControl {
    const control = this.controls.get(controlId);

    if (!control) {
      throw new Error(`Compliance control not found: ${controlId}`);
    }

    return control;
  }

  private requireFinding(findingId: string): ComplianceFinding {
    const finding = this.findings.get(findingId);

    if (!finding) {
      throw new Error(`Compliance finding not found: ${findingId}`);
    }

    return finding;
  }

  private requireAction(actionId: string): CorrectiveAction {
    const action = this.correctiveActions.get(actionId);

    if (!action) {
      throw new Error(`Corrective action not found: ${actionId}`);
    }

    return action;
  }

  private copyControl(control: ComplianceControl): ComplianceControl {
    return {
      ...control,
      evidenceReferences: [...control.evidenceReferences]
    };
  }

  private recordEvent(
    entityId: string,
    action: string,
    actorId: string
  ): void {
    const eventData = {
      id: randomUUID(),
      entityId,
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
