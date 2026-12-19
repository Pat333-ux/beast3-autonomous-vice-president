
import { createHash, randomUUID } from "node:crypto";

export type PerformanceStatus =
  | "ON_TARGET"
  | "NEEDS_IMPROVEMENT"
  | "UNDERPERFORMING"
  | "INSUFFICIENT_DATA";

export interface WeeklyOperations {
  tasksCreated: number;
  tasksCompleted: number;
  tasksFailed: number;
  tasksOutstanding: number;
}

export interface WeeklyPrograms {
  activePrograms: number;
  servicesRequested: number;
  servicesCompleted: number;
  servicesEscalated: number;
}

export interface WeeklyApprovals {
  requestsReceived: number;
  approved: number;
  rejected: number;
  pendingHumanReview: number;
  expired: number;
}

export interface WeeklyIncidents {
  incidentsOpened: number;
  incidentsResolved: number;
  incidentsOutstanding: number;
  criticalIncidents: number;
}

export interface WeeklyPerformanceInput {
  weekStarting: string;
  weekEnding: string;
  generatedBy: string;
  operations: WeeklyOperations;
  programs: WeeklyPrograms;
  approvals: WeeklyApprovals;
  incidents: WeeklyIncidents;
  performanceTargets?: {
    taskCompletionRate?: number;
    serviceCompletionRate?: number;
    incidentResolutionRate?: number;
  };
  executiveObservations?: string[];
}

export interface PerformanceIndicator {
  name: string;
  actual: number;
  target: number;
  status: PerformanceStatus;
  unit: "PERCENT" | "COUNT";
}

export interface WeeklyPerformanceReport {
  reportId: string;
  weekStarting: string;
  weekEnding: string;
  generatedAt: string;
  generatedBy: string;
  overallStatus: PerformanceStatus;
  indicators: PerformanceIndicator[];
  operations: WeeklyOperations;
  programs: WeeklyPrograms;
  approvals: WeeklyApprovals;
  incidents: WeeklyIncidents;
  observations: string[];
  recommendations: string[];
  reportHash: string;
}

export class WeeklyPerformanceReportGenerator {
  generate(
    input: WeeklyPerformanceInput
  ): WeeklyPerformanceReport {
    this.validate(input);

    const targets = {
      taskCompletionRate:
        input.performanceTargets?.taskCompletionRate ?? 90,
      serviceCompletionRate:
        input.performanceTargets?.serviceCompletionRate ?? 85,
      incidentResolutionRate:
        input.performanceTargets?.incidentResolutionRate ?? 90
    };

    const indicators: PerformanceIndicator[] = [
      this.createIndicator(
        "Task completion rate",
        input.operations.tasksCompleted,
        input.operations.tasksCreated,
        targets.taskCompletionRate
      ),
      this.createIndicator(
        "Service completion rate",
        input.programs.servicesCompleted,
        input.programs.servicesRequested,
        targets.serviceCompletionRate
      ),
      this.createIndicator(
        "Incident resolution rate",
        input.incidents.incidentsResolved,
        input.incidents.incidentsOpened,
        targets.incidentResolutionRate
      )
    ];

    const overallStatus = this.determineOverallStatus(
      indicators,
      input
    );

    const report: WeeklyPerformanceReport = {
      reportId: randomUUID(),
      weekStarting: input.weekStarting,
      weekEnding: input.weekEnding,
      generatedAt: new Date().toISOString(),
      generatedBy: input.generatedBy,
      overallStatus,
      indicators,
      operations: { ...input.operations },
      programs: { ...input.programs },
      approvals: { ...input.approvals },
      incidents: { ...input.incidents },
      observations: [...(input.executiveObservations ?? [])],
      recommendations: this.buildRecommendations(input, indicators),
      reportHash: ""
    };

    report.reportHash = this.calculateHash(report);

    return report;
  }

  verify(report: WeeklyPerformanceReport): boolean {
    return this.calculateHash({
      ...report,
      reportHash: ""
    }) === report.reportHash;
  }

  private createIndicator(
    name: string,
    numerator: number,
    denominator: number,
    target: number
  ): PerformanceIndicator {
    if (denominator === 0) {
      return {
        name,
        actual: 0,
        target,
        status: "INSUFFICIENT_DATA",
        unit: "PERCENT"
      };
    }

    const actual = Number(
      ((numerator / denominator) * 100).toFixed(2)
    );

    return {
      name,
      actual,
      target,
      status: actual >= target
        ? "ON_TARGET"
        : actual >= target * 0.8
          ? "NEEDS_IMPROVEMENT"
          : "UNDERPERFORMING",
      unit: "PERCENT"
    };
  }

  private determineOverallStatus(
    indicators: PerformanceIndicator[],
    input: WeeklyPerformanceInput
  ): PerformanceStatus {
    if (indicators.every(
      item => item.status === "INSUFFICIENT_DATA"
    )) {
      return "INSUFFICIENT_DATA";
    }

    if (
      input.incidents.criticalIncidents > 0 ||
      indicators.some(item => item.status === "UNDERPERFORMING")
    ) {
      return "UNDERPERFORMING";
    }

    if (
      indicators.some(
        item =>
          item.status === "NEEDS_IMPROVEMENT" ||
          item.status === "INSUFFICIENT_DATA"
      ) ||
      input.approvals.pendingHumanReview > 0 ||
      input.approvals.expired > 0 ||
      input.incidents.incidentsOutstanding > 0 ||
      input.programs.servicesEscalated > 0
    ) {
      return "NEEDS_IMPROVEMENT";
    }

    return "ON_TARGET";
  }

  private buildRecommendations(
    input: WeeklyPerformanceInput,
    indicators: PerformanceIndicator[]
  ): string[] {
    const recommendations: string[] = [];

    for (const indicator of indicators) {
      if (indicator.status === "UNDERPERFORMING") {
        recommendations.push(
          `Develop a corrective action plan for ${indicator.name.toLowerCase()}.`
        );
      }

      if (indicator.status === "NEEDS_IMPROVEMENT") {
        recommendations.push(
          `Monitor ${indicator.name.toLowerCase()} and identify process improvements.`
        );
      }

      if (indicator.status === "INSUFFICIENT_DATA") {
        recommendations.push(
          `Improve data collection for ${indicator.name.toLowerCase()}.`
        );
      }
    }

    if (input.approvals.pendingHumanReview > 0) {
      recommendations.push(
        "Review the human approval backlog with authorized decision-makers."
      );
    }

    if (input.approvals.expired > 0) {
      recommendations.push(
        "Review expired approval requests and determine whether resubmission is necessary."
      );
    }

    if (input.incidents.incidentsOutstanding > 0) {
      recommendations.push(
        "Assign owners and resolution deadlines to outstanding incidents."
      );
    }

    if (input.programs.servicesEscalated > 0) {
      recommendations.push(
        "Coordinate with program teams to address escalated service requests."
      );
    }

    if (input.incidents.criticalIncidents > 0) {
      recommendations.push(
        "Escalate critical incidents through the approved response procedure."
      );
    }

    if (recommendations.length === 0) {
      recommendations.push(
        "Continue monitoring performance against approved organizational targets."
      );
    }

    return recommendations;
  }

  private validate(input: WeeklyPerformanceInput): void {
    const start = Date.parse(input.weekStarting);
    const end = Date.parse(input.weekEnding);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error("Invalid reporting period.");
    }

    if (!input.generatedBy?.trim()) {
      throw new Error("Report generator identity is required.");
    }

    const groups = [
      input.operations,
      input.programs,
      input.approvals,
      input.incidents
    ];

    for (const group of groups) {
      for (const value of Object.values(group)) {
        if (
          typeof value !== "number" ||
          !Number.isFinite(value) ||
          value < 0
        ) {
          throw new Error(
            "Performance metrics must be non-negative numbers."
          );
        }
      }
    }

    if (
      input.operations.tasksCompleted +
      input.operations.tasksFailed +
      input.operations.tasksOutstanding >
      input.operations.tasksCreated
    ) {
      throw new Error("Operation totals exceed tasks created.");
    }

    if (
      input.programs.servicesCompleted +
      input.programs.servicesEscalated >
      input.programs.servicesRequested
    ) {
      throw new Error("Service totals exceed requests received.");
    }

    if (
      input.approvals.approved +
      input.approvals.rejected +
      input.approvals.pendingHumanReview +
      input.approvals.expired >
      input.approvals.requestsReceived
    ) {
      throw new Error("Approval totals exceed requests received.");
    }

    if (
      input.incidents.incidentsResolved +
      input.incidents.incidentsOutstanding >
      input.incidents.incidentsOpened
    ) {
      throw new Error("Incident totals exceed incidents opened.");
    }

    for (const target of Object.values(
      input.performanceTargets ?? {}
    )) {
      if (
        typeof target !== "number" ||
        !Number.isFinite(target) ||
        target < 0 ||
        target > 100
      ) {
        throw new Error("Performance targets must be between 0 and 100.");
      }
    }

    if (
      input.executiveObservations &&
      !Array.isArray(input.executiveObservations)
    ) {
      throw new Error("Executive observations must be an array.");
    }
  }

  private calculateHash(
    report: WeeklyPerformanceReport
  ): string {
    const { reportHash, ...payload } = report;

    return createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
  }
}
