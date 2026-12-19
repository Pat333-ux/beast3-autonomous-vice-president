
import { createHash, randomUUID } from "node:crypto";

export type ReportStatus = "NORMAL" | "ATTENTION_REQUIRED" | "CRITICAL";

export interface DailyOperationMetric {
  total: number;
  completed: number;
  pending: number;
  failed: number;
  cancelled: number;
}

export interface DailyApprovalMetric {
  requested: number;
  approved: number;
  rejected: number;
  awaitingHumanReview: number;
  expired: number;
}

export interface DailyIncidentMetric {
  opened: number;
  resolved: number;
  unresolved: number;
  critical: number;
}

export interface DailyProgramMetric {
  activePrograms: number;
  serviceRequests: number;
  completedServices: number;
  escalatedServices: number;
}

export interface DailyFinanceMetric {
  allocatedBudget: number;
  committedAmount: number;
  recordedExpenditure: number;
  pendingReviews: number;
  currency: string;
}

export interface DailyExecutiveReportInput {
  reportDate: string;
  generatedBy: string;
  operations: DailyOperationMetric;
  approvals: DailyApprovalMetric;
  incidents: DailyIncidentMetric;
  programs: DailyProgramMetric;
  finance: DailyFinanceMetric;
  outstandingDecisions: string[];
  executiveNotes?: string[];
}

export interface DailyExecutiveReport {
  reportId: string;
  reportDate: string;
  generatedAt: string;
  generatedBy: string;
  status: ReportStatus;
  summary: string;
  operations: DailyOperationMetric;
  approvals: DailyApprovalMetric;
  incidents: DailyIncidentMetric;
  programs: DailyProgramMetric;
  finance: DailyFinanceMetric;
  outstandingDecisions: string[];
  executiveNotes: string[];
  recommendations: string[];
  reportHash: string;
}

export class DailyExecutiveReportGenerator {
  generate(input: DailyExecutiveReportInput): DailyExecutiveReport {
    this.validate(input);

    const recommendations = this.buildRecommendations(input);
    const status = this.determineStatus(input);

    const summary = this.buildSummary(input, status);

    const report: DailyExecutiveReport = {
      reportId: randomUUID(),
      reportDate: input.reportDate,
      generatedAt: new Date().toISOString(),
      generatedBy: input.generatedBy,
      status,
      summary,
      operations: { ...input.operations },
      approvals: { ...input.approvals },
      incidents: { ...input.incidents },
      programs: { ...input.programs },
      finance: { ...input.finance },
      outstandingDecisions: [...input.outstandingDecisions],
      executiveNotes: [...(input.executiveNotes ?? [])],
      recommendations,
      reportHash: ""
    };

    report.reportHash = this.calculateHash(report);

    return report;
  }

  verify(report: DailyExecutiveReport): boolean {
    return this.calculateHash({
      ...report,
      reportHash: ""
    }) === report.reportHash;
  }

  private determineStatus(
    input: DailyExecutiveReportInput
  ): ReportStatus {
    if (
      input.incidents.critical > 0 ||
      input.operations.failed > 0
    ) {
      return "CRITICAL";
    }

    if (
      input.incidents.unresolved > 0 ||
      input.approvals.awaitingHumanReview > 0 ||
      input.approvals.expired > 0 ||
      input.finance.pendingReviews > 0 ||
      input.programs.escalatedServices > 0 ||
      input.outstandingDecisions.length > 0
    ) {
      return "ATTENTION_REQUIRED";
    }

    return "NORMAL";
  }

  private buildSummary(
    input: DailyExecutiveReportInput,
    status: ReportStatus
  ): string {
    return [
      `Daily executive report for ${input.reportDate}.`,
      `Overall status: ${status}.`,
      `Operations completed: ${input.operations.completed} of ${input.operations.total}.`,
      `Approvals awaiting human review: ${input.approvals.awaitingHumanReview}.`,
      `Unresolved incidents: ${input.incidents.unresolved}.`,
      `Active programs: ${input.programs.activePrograms}.`,
      `Outstanding executive decisions: ${input.outstandingDecisions.length}.`
    ].join(" ");
  }

  private buildRecommendations(
    input: DailyExecutiveReportInput
  ): string[] {
    const recommendations: string[] = [];

    if (input.operations.failed > 0) {
      recommendations.push(
        "Review failed operations and document corrective actions."
      );
    }

    if (input.approvals.awaitingHumanReview > 0) {
      recommendations.push(
        "Route pending approvals to authorized human reviewers."
      );
    }

    if (input.approvals.expired > 0) {
      recommendations.push(
        "Review expired approvals and determine whether new authorization is required."
      );
    }

    if (input.incidents.unresolved > 0) {
      recommendations.push(
        "Review unresolved incidents and confirm responsible owners."
      );
    }

    if (input.incidents.critical > 0) {
      recommendations.push(
        "Escalate critical incidents through the approved incident-response process."
      );
    }

    if (input.programs.escalatedServices > 0) {
      recommendations.push(
        "Review escalated service requests with the responsible program teams."
      );
    }

    if (input.finance.pendingReviews > 0) {
      recommendations.push(
        "Send pending financial reviews to authorized reviewers."
      );
    }

    if (input.outstandingDecisions.length > 0) {
      recommendations.push(
        "Prepare outstanding executive decisions for authorized review."
      );
    }

    if (recommendations.length === 0) {
      recommendations.push(
        "Continue routine monitoring under currently approved policies."
      );
    }

    return recommendations;
  }

  private validate(input: DailyExecutiveReportInput): void {
    if (!input.generatedBy?.trim()) {
      throw new Error("Report generator identity is required.");
    }

    if (!Number.isFinite(Date.parse(input.reportDate))) {
      throw new Error("Invalid report date.");
    }

    const metricGroups = [
      input.operations,
      input.approvals,
      input.incidents,
      input.programs
    ];

    for (const group of metricGroups) {
      for (const value of Object.values(group)) {
        if (
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          value < 0
        ) {
          throw new Error("Report metrics must be non-negative numbers.");
        }
      }
    }

    const operationCounts = input.operations;

    if (
      operationCounts.completed +
      operationCounts.pending +
      operationCounts.failed +
      operationCounts.cancelled > operationCounts.total
    ) {
      throw new Error(
        "Operation status totals cannot exceed total operations."
      );
    }

    const approvalCounts = input.approvals;

    if (
      approvalCounts.approved +
      approvalCounts.rejected +
      approvalCounts.awaitingHumanReview +
      approvalCounts.expired > approvalCounts.requested
    ) {
      throw new Error(
        "Approval status totals cannot exceed approval requests."
      );
    }

    for (const amount of [
      input.finance.allocatedBudget,
      input.finance.committedAmount,
      input.finance.recordedExpenditure,
      input.finance.pendingReviews
    ]) {
      if (!Number.isFinite(amount) || amount < 0) {
        throw new Error("Invalid financial metric.");
      }
    }

    if (!input.finance.currency?.trim()) {
      throw new Error("Financial reporting currency is required.");
    }

    if (
      input.finance.committedAmount >
      input.finance.allocatedBudget
    ) {
      throw new Error("Committed amount exceeds allocated budget.");
    }

    if (
      input.finance.recordedExpenditure >
      input.finance.committedAmount
    ) {
      throw new Error(
        "Recorded expenditure exceeds committed amount."
      );
    }

    if (!Array.isArray(input.outstandingDecisions)) {
      throw new Error("Outstanding decisions must be an array.");
    }

    if (
      input.executiveNotes &&
      !Array.isArray(input.executiveNotes)
    ) {
      throw new Error("Executive notes must be an array.");
    }
  }

  private calculateHash(
    report: DailyExecutiveReport
  ): string {
    const {
      reportHash,
      ...payload
    } = report;

    return createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
  }
}
