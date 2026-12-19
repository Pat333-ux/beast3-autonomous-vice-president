
export type ExecutiveHealthStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "CRITICAL"
  | "UNKNOWN";

export interface ExecutiveLeadershipStatus {
  executiveName: string;
  role: string;
  availability: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
  lastVerifiedAt?: string;
  authorityVerified: boolean;
}

export interface ExecutiveOperationalMetrics {
  activeTasks: number;
  completedTasks: number;
  failedTasks: number;
  overdueTasks: number;
  activeIncidents: number;
}

export interface ExecutiveApprovalMetrics {
  pending: number;
  overdue: number;
  escalated: number;
  awaitingHumanReview: number;
}

export interface ExecutiveFinancialMetrics {
  allocatedBudget: number;
  committedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  dataVerified: boolean;
}

export interface ExecutiveSystemMetrics {
  overallStatus: ExecutiveHealthStatus;
  healthyComponents: number;
  degradedComponents: number;
  unavailableComponents: number;
  unknownComponents: number;
  lastCheckedAt?: string;
}

export interface ExecutiveDashboardSource {
  getLeadershipStatus(): Promise<ExecutiveLeadershipStatus>;
  getOperationalMetrics(): Promise<ExecutiveOperationalMetrics>;
  getApprovalMetrics(): Promise<ExecutiveApprovalMetrics>;
  getFinancialMetrics(): Promise<ExecutiveFinancialMetrics>;
  getSystemMetrics(): Promise<ExecutiveSystemMetrics>;
}

export interface ExecutiveDashboardSnapshot {
  generatedAt: string;
  overallStatus: ExecutiveHealthStatus;
  leadership: ExecutiveLeadershipStatus;
  operations: ExecutiveOperationalMetrics;
  approvals: ExecutiveApprovalMetrics;
  finance: ExecutiveFinancialMetrics;
  systems: ExecutiveSystemMetrics;
  warnings: string[];
  sourceDataComplete: boolean;
}

export class ExecutiveDashboard {
  constructor(
    private readonly source: ExecutiveDashboardSource
  ) {}

  async generateSnapshot(): Promise<ExecutiveDashboardSnapshot> {
    const warnings: string[] = [];

    const results = await Promise.allSettled([
      this.source.getLeadershipStatus(),
      this.source.getOperationalMetrics(),
      this.source.getApprovalMetrics(),
      this.source.getFinancialMetrics(),
      this.source.getSystemMetrics()
    ]);

    const [
      leadershipResult,
      operationsResult,
      approvalsResult,
      financeResult,
      systemsResult
    ] = results;

    const leadership = this.getValue(
      leadershipResult,
      "Leadership information is unavailable.",
      warnings
    );

    const operations = this.getValue(
      operationsResult,
      "Operational metrics are unavailable.",
      warnings
    );

    const approvals = this.getValue(
      approvalsResult,
      "Approval metrics are unavailable.",
      warnings
    );

    const finance = this.getValue(
      financeResult,
      "Financial metrics are unavailable.",
      warnings
    );

    const systems = this.getValue(
      systemsResult,
      "System health information is unavailable.",
      warnings
    );

    if (leadership && !leadership.authorityVerified) {
      warnings.push("Executive authority could not be verified.");
    }

    if (finance && !finance.dataVerified) {
      warnings.push("Financial source data has not been verified.");
    }

    if (approvals && approvals.awaitingHumanReview > 0) {
      warnings.push(
        `${approvals.awaitingHumanReview} approval requests require human review.`
      );
    }

    if (operations && operations.failedTasks > 0) {
      warnings.push(
        `${operations.failedTasks} operational tasks have failed.`
      );
    }

    if (systems && systems.overallStatus !== "HEALTHY") {
      warnings.push(
        `System health is currently ${systems.overallStatus}.`
      );
    }

    const sourceDataComplete = results.every(
      (result) => result.status === "fulfilled"
    );

    const overallStatus = this.determineOverallStatus(
      leadership,
      operations,
      approvals,
      finance,
      systems,
      sourceDataComplete
    );

    return {
      generatedAt: new Date().toISOString(),
      overallStatus,
      leadership: leadership ?? this.emptyLeadership(),
      operations: operations ?? this.emptyOperations(),
      approvals: approvals ?? this.emptyApprovals(),
      finance: finance ?? this.emptyFinance(),
      systems: systems ?? this.emptySystems(),
      warnings,
      sourceDataComplete
    };
  }

  private getValue<T>(
    result: PromiseSettledResult<T>,
    warning: string,
    warnings: string[]
  ): T | undefined {
    if (result.status === "fulfilled") {
      return result.value;
    }

    warnings.push(warning);
    return undefined;
  }

  private determineOverallStatus(
    leadership: ExecutiveLeadershipStatus | undefined,
    operations: ExecutiveOperationalMetrics | undefined,
    approvals: ExecutiveApprovalMetrics | undefined,
    finance: ExecutiveFinancialMetrics | undefined,
    systems: ExecutiveSystemMetrics | undefined,
    sourceDataComplete: boolean
  ): ExecutiveHealthStatus {
    if (!sourceDataComplete || !systems || !leadership) {
      return "UNKNOWN";
    }

    if (
      systems.overallStatus === "CRITICAL" ||
      systems.unavailableComponents > 0 ||
      operations?.failedTasks &&
        operations.failedTasks > 10 ||
      leadership.availability === "UNKNOWN"
    ) {
      return "CRITICAL";
    }

    if (
      systems.overallStatus === "DEGRADED" ||
      leadership.availability === "UNAVAILABLE" ||
      !leadership.authorityVerified ||
      (finance !== undefined && !finance.dataVerified) ||
      (approvals !== undefined && approvals.overdue > 0) ||
      (operations !== undefined && operations.overdueTasks > 0)
    ) {
      return "DEGRADED";
    }

    return "HEALTHY";
  }

  private emptyLeadership(): ExecutiveLeadershipStatus {
    return {
      executiveName: "Unavailable",
      role: "Unverified",
      availability: "UNKNOWN",
      authorityVerified: false
    };
  }

  private emptyOperations(): ExecutiveOperationalMetrics {
    return {
      activeTasks: 0,
      completedTasks: 0,
      failedTasks: 0,
      overdueTasks: 0,
      activeIncidents: 0
    };
  }

  private emptyApprovals(): ExecutiveApprovalMetrics {
    return {
      pending: 0,
      overdue: 0,
      escalated: 0,
      awaitingHumanReview: 0
    };
  }

  private emptyFinance(): ExecutiveFinancialMetrics {
    return {
      allocatedBudget: 0,
      committedAmount: 0,
      spentAmount: 0,
      remainingAmount: 0,
      dataVerified: false
    };
  }

  private emptySystems(): ExecutiveSystemMetrics {
    return {
      overallStatus: "UNKNOWN",
      healthyComponents: 0,
      degradedComponents: 0,
      unavailableComponents: 0,
      unknownComponents: 0
    };
  }
}
