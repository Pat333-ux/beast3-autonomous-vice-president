
export type ApprovalDashboardHealth =
  | "HEALTHY"
  | "DEGRADED"
  | "CRITICAL"
  | "UNKNOWN";

export interface ApprovalQueueMetrics {
  pending: number;
  approved: number;
  rejected: number;
  expired: number;
  escalated: number;
  awaitingHumanReview: number;
  overdue: number;
}

export interface ApprovalRiskMetrics {
  low: number;
  medium: number;
  high: number;
  critical: number;
}

export interface DelegationMetrics {
  active: number;
  expired: number;
  revoked: number;
  pendingVerification: number;
}

export interface ApprovalPerformanceMetrics {
  averageDecisionTimeMs: number;
  decisionsToday: number;
  decisionsThisWeek: number;
  oldestPendingAgeMs: number;
}

export interface ApprovalDashboardSource {
  getQueueMetrics(): Promise<ApprovalQueueMetrics>;
  getRiskMetrics(): Promise<ApprovalRiskMetrics>;
  getDelegationMetrics(): Promise<DelegationMetrics>;
  getPerformanceMetrics(): Promise<ApprovalPerformanceMetrics>;
}

export interface ApprovalsDashboardSnapshot {
  generatedAt: string;
  health: ApprovalDashboardHealth;
  queue: ApprovalQueueMetrics;
  risk: ApprovalRiskMetrics;
  delegations: DelegationMetrics;
  performance: ApprovalPerformanceMetrics;
  warnings: string[];
  sourceDataComplete: boolean;
}

export class ApprovalsDashboard {
  constructor(
    private readonly source: ApprovalDashboardSource
  ) {}

  async generateSnapshot(): Promise<ApprovalsDashboardSnapshot> {
    const warnings: string[] = [];

    const results = await Promise.allSettled([
      this.source.getQueueMetrics(),
      this.source.getRiskMetrics(),
      this.source.getDelegationMetrics(),
      this.source.getPerformanceMetrics()
    ]);

    const [queueResult, riskResult, delegationResult, performanceResult] =
      results;

    const queue = this.readValue(
      queueResult,
      "Approval queue metrics are unavailable.",
      warnings
    );

    const risk = this.readValue(
      riskResult,
      "Approval risk metrics are unavailable.",
      warnings
    );

    const delegations = this.readValue(
      delegationResult,
      "Delegation metrics are unavailable.",
      warnings
    );

    const performance = this.readValue(
      performanceResult,
      "Approval performance metrics are unavailable.",
      warnings
    );

    if (queue?.overdue) {
      warnings.push(`${queue.overdue} approval requests are overdue.`);
    }

    if (queue?.awaitingHumanReview) {
      warnings.push(
        `${queue.awaitingHumanReview} requests require human review.`
      );
    }

    if (queue?.escalated) {
      warnings.push(`${queue.escalated} requests have been escalated.`);
    }

    if (risk?.critical) {
      warnings.push(
        `${risk.critical} critical-risk requests require restricted handling.`
      );
    }

    if (delegations?.pendingVerification) {
      warnings.push(
        `${delegations.pendingVerification} delegations require verification.`
      );
    }

    const sourceDataComplete = results.every(
      (result) => result.status === "fulfilled"
    );

    const health = this.calculateHealth(
      queue,
      risk,
      delegations,
      sourceDataComplete
    );

    return {
      generatedAt: new Date().toISOString(),
      health,
      queue: queue ?? this.emptyQueue(),
      risk: risk ?? this.emptyRisk(),
      delegations: delegations ?? this.emptyDelegations(),
      performance: performance ?? this.emptyPerformance(),
      warnings,
      sourceDataComplete
    };
  }

  private readValue<T>(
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

  private calculateHealth(
    queue: ApprovalQueueMetrics | undefined,
    risk: ApprovalRiskMetrics | undefined,
    delegations: DelegationMetrics | undefined,
    sourceDataComplete: boolean
  ): ApprovalDashboardHealth {
    if (!sourceDataComplete || !queue || !risk || !delegations) {
      return "UNKNOWN";
    }

    if (risk.critical > 0) {
      return "CRITICAL";
    }

    if (
      queue.overdue > 0 ||
      queue.escalated > 0 ||
      queue.awaitingHumanReview > 0 ||
      delegations.pendingVerification > 0
    ) {
      return "DEGRADED";
    }

    return "HEALTHY";
  }

  private emptyQueue(): ApprovalQueueMetrics {
    return {
      pending: 0,
      approved: 0,
      rejected: 0,
      expired: 0,
      escalated: 0,
      awaitingHumanReview: 0,
      overdue: 0
    };
  }

  private emptyRisk(): ApprovalRiskMetrics {
    return {
      low: 0,
      medium: 0,
      high: 0,
      critical: 0
    };
  }

  private emptyDelegations(): DelegationMetrics {
    return {
      active: 0,
      expired: 0,
      revoked: 0,
      pendingVerification: 0
    };
  }

  private emptyPerformance(): ApprovalPerformanceMetrics {
    return {
      averageDecisionTimeMs: 0,
      decisionsToday: 0,
      decisionsThisWeek: 0,
      oldestPendingAgeMs: 0
    };
  }
}
