
import { createHash, randomUUID } from "node:crypto";

export type ExceptionCategory =
  | "OPERATIONAL"
  | "GOVERNANCE"
  | "APPROVAL"
  | "FINANCIAL"
  | "COMPLIANCE"
  | "SECURITY"
  | "PROGRAM"
  | "INTEGRATION"
  | "DATA_INTEGRITY";

export type ExceptionSeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type ExceptionStatus =
  | "OPEN"
  | "UNDER_REVIEW"
  | "ESCALATED"
  | "RESOLVED"
  | "CLOSED";

export interface ExceptionInput {
  referenceId: string;
  category: ExceptionCategory;
  severity: ExceptionSeverity;
  title: string;
  description: string;
  detectedAt?: string;
  source: string;
  assignedTo?: string;
  relatedRecordIds?: string[];
  requiresHumanReview: boolean;
}

export interface ExceptionRecord {
  id: string;
  referenceId: string;
  category: ExceptionCategory;
  severity: ExceptionSeverity;
  title: string;
  description: string;
  status: ExceptionStatus;
  detectedAt: string;
  recordedAt: string;
  source: string;
  assignedTo?: string;
  relatedRecordIds: string[];
  requiresHumanReview: boolean;
  resolutionNote?: string;
  updatedAt: string;
}

export interface ExceptionReport {
  reportId: string;
  generatedAt: string;
  generatedBy: string;
  reportingPeriodStart: string;
  reportingPeriodEnd: string;
  totalExceptions: number;
  openExceptions: number;
  escalatedExceptions: number;
  resolvedExceptions: number;
  criticalExceptions: number;
  exceptionsByCategory: Record<ExceptionCategory, number>;
  exceptionsBySeverity: Record<ExceptionSeverity, number>;
  exceptions: ExceptionRecord[];
  recommendations: string[];
  reportHash: string;
}

const CATEGORIES: ExceptionCategory[] = [
  "OPERATIONAL",
  "GOVERNANCE",
  "APPROVAL",
  "FINANCIAL",
  "COMPLIANCE",
  "SECURITY",
  "PROGRAM",
  "INTEGRATION",
  "DATA_INTEGRITY"
];

const SEVERITIES: ExceptionSeverity[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL"
];

const TRANSITIONS: Record<ExceptionStatus, ExceptionStatus[]> = {
  OPEN: ["UNDER_REVIEW", "ESCALATED", "RESOLVED"],
  UNDER_REVIEW: ["ESCALATED", "RESOLVED", "CLOSED"],
  ESCALATED: ["UNDER_REVIEW", "RESOLVED"],
  RESOLVED: ["CLOSED", "UNDER_REVIEW"],
  CLOSED: []
};

export class ExceptionReportManager {
  private exceptions: ExceptionRecord[] = [];

  register(input: ExceptionInput): ExceptionRecord {
    this.validateInput(input);

    if (
      this.exceptions.some(
        item => item.referenceId === input.referenceId
      )
    ) {
      throw new Error("Duplicate exception reference.");
    }

    const now = new Date().toISOString();

    const record: ExceptionRecord = {
      id: randomUUID(),
      referenceId: input.referenceId,
      category: input.category,
      severity: input.severity,
      title: input.title.trim(),
      description: input.description.trim(),
      status: "OPEN",
      detectedAt: input.detectedAt ?? now,
      recordedAt: now,
      source: input.source,
      assignedTo: input.assignedTo,
      relatedRecordIds: [...(input.relatedRecordIds ?? [])],
      requiresHumanReview: input.requiresHumanReview,
      updatedAt: now
    };

    this.exceptions.push(record);

    return this.clone(record);
  }

  updateStatus(
    id: string,
    nextStatus: ExceptionStatus,
    updatedBy: string,
    resolutionNote?: string
  ): ExceptionRecord {
    if (!updatedBy.trim()) {
      throw new Error("Updating actor identity is required.");
    }

    const record = this.exceptions.find(item => item.id === id);

    if (!record) {
      throw new Error("Exception record not found.");
    }

    if (!TRANSITIONS[record.status].includes(nextStatus)) {
      throw new Error(
        `Invalid exception transition: ${record.status} -> ${nextStatus}`
      );
    }

    if (
      nextStatus === "RESOLVED" &&
      !resolutionNote?.trim()
    ) {
      throw new Error("Resolution note is required.");
    }

    if (
      record.requiresHumanReview &&
      nextStatus === "RESOLVED" &&
      updatedBy === "AUTONOMOUS_VICE_PRESIDENT"
    ) {
      throw new Error(
        "Human review is required before resolving this exception."
      );
    }

    record.status = nextStatus;
    record.updatedAt = new Date().toISOString();

    if (resolutionNote) {
      record.resolutionNote = resolutionNote.trim();
    }

    return this.clone(record);
  }

  assign(
    id: string,
    assignedTo: string,
    updatedBy: string
  ): ExceptionRecord {
    if (!assignedTo.trim() || !updatedBy.trim()) {
      throw new Error("Assignee and updating actor are required.");
    }

    const record = this.exceptions.find(item => item.id === id);

    if (!record) {
      throw new Error("Exception record not found.");
    }

    if (record.status === "CLOSED") {
      throw new Error("Closed exceptions cannot be reassigned.");
    }

    record.assignedTo = assignedTo;
    record.updatedAt = new Date().toISOString();

    return this.clone(record);
  }

  getById(id: string): ExceptionRecord | undefined {
    const record = this.exceptions.find(item => item.id === id);

    return record ? this.clone(record) : undefined;
  }

  list(options: {
    category?: ExceptionCategory;
    severity?: ExceptionSeverity;
    status?: ExceptionStatus;
    assignedTo?: string;
    limit?: number;
  } = {}): ExceptionRecord[] {
    const limit = options.limit ?? 100;

    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("Invalid exception list limit.");
    }

    return this.exceptions
      .filter(item =>
        (!options.category || item.category === options.category) &&
        (!options.severity || item.severity === options.severity) &&
        (!options.status || item.status === options.status) &&
        (!options.assignedTo || item.assignedTo === options.assignedTo)
      )
      .slice(-limit)
      .map(item => this.clone(item));
  }

  generateReport(
    generatedBy: string,
    reportingPeriodStart: string,
    reportingPeriodEnd: string
  ): ExceptionReport {
    if (!generatedBy.trim()) {
      throw new Error("Report generator identity is required.");
    }

    const start = Date.parse(reportingPeriodStart);
    const end = Date.parse(reportingPeriodEnd);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error("Invalid reporting period.");
    }

    const exceptions = this.exceptions.filter(item => {
      const timestamp = Date.parse(item.detectedAt);
      return timestamp >= start && timestamp <= end;
    });

    const openExceptions = exceptions.filter(
      item => item.status === "OPEN" ||
        item.status === "UNDER_REVIEW"
    ).length;

    const escalatedExceptions = exceptions.filter(
      item => item.status === "ESCALATED"
    ).length;

    const resolvedExceptions = exceptions.filter(
      item => item.status === "RESOLVED" ||
        item.status === "CLOSED"
    ).length;

    const exceptionsByCategory = Object.fromEntries(
      CATEGORIES.map(category => [
        category,
        exceptions.filter(item => item.category === category).length
      ])
    ) as Record<ExceptionCategory, number>;

    const exceptionsBySeverity = Object.fromEntries(
      SEVERITIES.map(severity => [
        severity,
        exceptions.filter(item => item.severity === severity).length
      ])
    ) as Record<ExceptionSeverity, number>;

    const report: ExceptionReport = {
      reportId: randomUUID(),
      generatedAt: new Date().toISOString(),
      generatedBy,
      reportingPeriodStart,
      reportingPeriodEnd,
      totalExceptions: exceptions.length,
      openExceptions,
      escalatedExceptions,
      resolvedExceptions,
      criticalExceptions: exceptionsBySeverity.CRITICAL,
      exceptionsByCategory,
      exceptionsBySeverity,
      exceptions: exceptions.map(item => this.clone(item)),
      recommendations: this.buildRecommendations(exceptions),
      reportHash: ""
    };

    report.reportHash = this.calculateHash(report);

    return report;
  }

  verifyReport(report: ExceptionReport): boolean {
    return this.calculateHash({
      ...report,
      reportHash: ""
    }) === report.reportHash;
  }

  private buildRecommendations(
    exceptions: ExceptionRecord[]
  ): string[] {
    const recommendations: string[] = [];

    if (exceptions.some(item => item.severity === "CRITICAL")) {
      recommendations.push(
        "Immediately route critical exceptions through the approved incident escalation process."
      );
    }

    if (exceptions.some(item => item.status === "OPEN")) {
      recommendations.push(
        "Assign accountable owners and review deadlines to open exceptions."
      );
    }

    if (exceptions.some(item => item.status === "ESCALATED")) {
      recommendations.push(
        "Review escalated exceptions with the appropriate governing authority."
      );
    }

    if (
      exceptions.some(item =>
        item.category === "DATA_INTEGRITY"
      )
    ) {
      recommendations.push(
        "Verify affected records against independently retained audit evidence."
      );
    }

    if (
      exceptions.some(item =>
        item.category === "FINANCIAL"
      )
    ) {
      recommendations.push(
        "Refer financial exceptions to authorized financial reviewers."
      );
    }

    if (recommendations.length === 0) {
      recommendations.push(
        "Continue routine exception monitoring."
      );
    }

    return recommendations;
  }

  private validateInput(input: ExceptionInput): void {
    if (
      !input.referenceId?.trim() ||
      !input.title?.trim() ||
      !input.description?.trim() ||
      !input.source?.trim()
    ) {
      throw new Error("Required exception information is missing.");
    }

    if (!CATEGORIES.includes(input.category)) {
      throw new Error("Invalid exception category.");
    }

    if (!SEVERITIES.includes(input.severity)) {
      throw new Error("Invalid exception severity.");
    }

    if (
      input.detectedAt &&
      !Number.isFinite(Date.parse(input.detectedAt))
    ) {
      throw new Error("Invalid exception detection date.");
    }
  }

  private clone(record: ExceptionRecord): ExceptionRecord {
    return {
      ...record,
      relatedRecordIds: [...record.relatedRecordIds]
    };
  }

  private calculateHash(report: ExceptionReport): string {
    const { reportHash, ...payload } = report;

    return createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
  }
}
