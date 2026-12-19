
import { randomUUID } from "node:crypto";

export type FinancialEscalationSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type FinancialEscalationCategory =
  | "SPENDING_LIMIT_EXCEEDED"
  | "BUDGET_OVERAGE"
  | "UNAUTHORIZED_TRANSACTION"
  | "DUPLICATE_TRANSACTION"
  | "SUSPICIOUS_ACTIVITY"
  | "MISSING_DOCUMENTATION"
  | "RESTRICTED_PAYEE"
  | "POLICY_VIOLATION"
  | "FINANCIAL_SYSTEM_FAILURE"
  | "OTHER";

export type FinancialEscalationStatus =
  | "OPEN"
  | "ASSIGNED"
  | "UNDER_REVIEW"
  | "RESOLVED"
  | "REJECTED"
  | "CLOSED";

export type FinancialEscalationRecipient =
  | "EXECUTIVE_GOVERNING_OFFICER"
  | "AUTHORIZED_FINANCE_OFFICER"
  | "INDEPENDENT_REVIEWER";

export interface FinancialEscalationInput {
  referenceId: string;
  category: FinancialEscalationCategory;
  severity: FinancialEscalationSeverity;
  department: string;
  description: string;
  amount?: number;
  currency?: string;
  evidenceReferences?: string[];
  detectedBy: string;
}

export interface FinancialEscalationRecord {
  escalationId: string;
  referenceId: string;
  category: FinancialEscalationCategory;
  severity: FinancialEscalationSeverity;
  status: FinancialEscalationStatus;
  department: string;
  description: string;
  amount?: number;
  currency?: string;
  evidenceReferences: string[];
  detectedBy: string;
  assignedTo?: string;
  recipient: FinancialEscalationRecipient;
  createdAt: string;
  updatedAt: string;
  resolution?: string;
  eventHistory: FinancialEscalationEvent[];
}

export interface FinancialEscalationEvent {
  eventId: string;
  action: string;
  actorId: string;
  timestamp: string;
  details: string;
}

export interface FinancialEscalationConfig {
  enabled: boolean;
  criticalSeverityRecipient: FinancialEscalationRecipient;
  highSeverityRecipient: FinancialEscalationRecipient;
  defaultRecipient: FinancialEscalationRecipient;
  requireEvidenceForResolution: boolean;
}

const DEFAULT_CONFIG: FinancialEscalationConfig = {
  enabled: true,
  criticalSeverityRecipient: "EXECUTIVE_GOVERNING_OFFICER",
  highSeverityRecipient: "AUTHORIZED_FINANCE_OFFICER",
  defaultRecipient: "AUTHORIZED_FINANCE_OFFICER",
  requireEvidenceForResolution: true
};

export class FinancialEscalation {
  private readonly records = new Map<
    string,
    FinancialEscalationRecord
  >();

  private readonly config: FinancialEscalationConfig;

  constructor(
    config: Partial<FinancialEscalationConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  create(
    input: FinancialEscalationInput
  ): FinancialEscalationRecord {
    if (!this.config.enabled) {
      throw new Error("Financial escalation is disabled.");
    }

    this.validateInput(input);

    const now = new Date().toISOString();
    const recipient = this.selectRecipient(input.severity);

    const record: FinancialEscalationRecord = {
      escalationId: randomUUID(),
      referenceId: input.referenceId,
      category: input.category,
      severity: input.severity,
      status: "OPEN",
      department: input.department,
      description: input.description,
      amount: input.amount,
      currency: input.currency?.toUpperCase(),
      evidenceReferences: [
        ...(input.evidenceReferences ?? [])
      ],
      detectedBy: input.detectedBy,
      recipient,
      createdAt: now,
      updatedAt: now,
      eventHistory: [
        this.event(
          "ESCALATION_CREATED",
          input.detectedBy,
          "Financial exception registered."
        )
      ]
    };

    this.records.set(record.escalationId, record);

    return this.copy(record);
  }

  assign(
    escalationId: string,
    assignedTo: string,
    actorId: string
  ): FinancialEscalationRecord {
    const record = this.getMutableRecord(escalationId);

    if (!assignedTo.trim() || !actorId.trim()) {
      throw new Error("Assignee and actor are required.");
    }

    if (
      record.status !== "OPEN" &&
      record.status !== "ASSIGNED"
    ) {
      throw new Error("Escalation cannot be assigned in this state.");
    }

    record.assignedTo = assignedTo;
    record.status = "ASSIGNED";
    this.addEvent(
      record,
      "ESCALATION_ASSIGNED",
      actorId,
      `Assigned to ${assignedTo}.`
    );

    return this.copy(record);
  }

  beginReview(
    escalationId: string,
    actorId: string
  ): FinancialEscalationRecord {
    const record = this.getMutableRecord(escalationId);

    if (!actorId.trim()) {
      throw new Error("Reviewer identity is required.");
    }

    if (
      record.status !== "ASSIGNED" &&
      record.status !== "OPEN"
    ) {
      throw new Error("Escalation is not available for review.");
    }

    record.status = "UNDER_REVIEW";

    this.addEvent(
      record,
      "REVIEW_STARTED",
      actorId,
      "Financial escalation review started."
    );

    return this.copy(record);
  }

  resolve(
    escalationId: string,
    actorId: string,
    resolution: string,
    evidenceReferences: string[] = []
  ): FinancialEscalationRecord {
    const record = this.getMutableRecord(escalationId);

    if (!actorId.trim() || !resolution.trim()) {
      throw new Error("Actor and resolution are required.");
    }

    if (record.status !== "UNDER_REVIEW") {
      throw new Error(
        "Escalation must be under review before resolution."
      );
    }

    if (
      this.config.requireEvidenceForResolution &&
      evidenceReferences.length === 0
    ) {
      throw new Error(
        "Resolution evidence is required by policy."
      );
    }

    record.status = "RESOLVED";
    record.resolution = resolution;
    record.evidenceReferences.push(...evidenceReferences);

    this.addEvent(
      record,
      "ESCALATION_RESOLVED",
      actorId,
      resolution
    );

    return this.copy(record);
  }

  reject(
    escalationId: string,
    actorId: string,
    reason: string
  ): FinancialEscalationRecord {
    const record = this.getMutableRecord(escalationId);

    if (!actorId.trim() || !reason.trim()) {
      throw new Error("Actor and rejection reason are required.");
    }

    if (
      record.status === "RESOLVED" ||
      record.status === "CLOSED" ||
      record.status === "REJECTED"
    ) {
      throw new Error("Escalation is already finalized.");
    }

    record.status = "REJECTED";

    this.addEvent(
      record,
      "ESCALATION_REJECTED",
      actorId,
      reason
    );

    return this.copy(record);
  }

  close(
    escalationId: string,
    actorId: string
  ): FinancialEscalationRecord {
    const record = this.getMutableRecord(escalationId);

    if (
      record.status !== "RESOLVED" &&
      record.status !== "REJECTED"
    ) {
      throw new Error(
        "Only resolved or rejected escalations can be closed."
      );
    }

    record.status = "CLOSED";

    this.addEvent(
      record,
      "ESCALATION_CLOSED",
      actorId,
      "Financial escalation closed."
    );

    return this.copy(record);
  }

  get(escalationId: string): FinancialEscalationRecord | undefined {
    const record = this.records.get(escalationId);
    return record ? this.copy(record) : undefined;
  }

  listOpen(): FinancialEscalationRecord[] {
    return [...this.records.values()]
      .filter(
        (record) =>
          record.status !== "CLOSED" &&
          record.status !== "REJECTED"
      )
      .sort((a, b) => {
        const severityOrder: Record<
          FinancialEscalationSeverity,
          number
        > = {
          CRITICAL: 4,
          HIGH: 3,
          MEDIUM: 2,
          LOW: 1
        };

        return (
          severityOrder[b.severity] -
          severityOrder[a.severity] ||
          Date.parse(a.createdAt) - Date.parse(b.createdAt)
        );
      })
      .map((record) => this.copy(record));
  }

  private selectRecipient(
    severity: FinancialEscalationSeverity
  ): FinancialEscalationRecipient {
    if (severity === "CRITICAL") {
      return this.config.criticalSeverityRecipient;
    }

    if (severity === "HIGH") {
      return this.config.highSeverityRecipient;
    }

    return this.config.defaultRecipient;
  }

  private validateInput(
    input: FinancialEscalationInput
  ): void {
    if (
      !input.referenceId.trim() ||
      !input.department.trim() ||
      !input.description.trim() ||
      !input.detectedBy.trim()
    ) {
      throw new Error(
        "Reference, department, description, and detector are required."
      );
    }

    if (
      input.amount !== undefined &&
      (!Number.isFinite(input.amount) || input.amount < 0)
    ) {
      throw new Error("Escalation amount is invalid.");
    }

    if (
      input.amount !== undefined &&
      !input.currency?.trim()
    ) {
      throw new Error(
        "Currency is required when an amount is supplied."
      );
    }
  }

  private getMutableRecord(
    escalationId: string
  ): FinancialEscalationRecord {
    const record = this.records.get(escalationId);

    if (!record) {
      throw new Error("Financial escalation not found.");
    }

    return record;
  }

  private event(
    action: string,
    actorId: string,
    details: string
  ): FinancialEscalationEvent {
    return {
      eventId: randomUUID(),
      action,
      actorId,
      timestamp: new Date().toISOString(),
      details
    };
  }

  private addEvent(
    record: FinancialEscalationRecord,
    action: string,
    actorId: string,
    details: string
  ): void {
    const event = this.event(action, actorId, details);

    record.eventHistory.push(event);
    record.updatedAt = event.timestamp;
  }

  private copy(
    record: FinancialEscalationRecord
  ): FinancialEscalationRecord {
    return {
      ...record,
      evidenceReferences: [...record.evidenceReferences],
      eventHistory: record.eventHistory.map((event) => ({
        ...event
      }))
    };
  }
}
