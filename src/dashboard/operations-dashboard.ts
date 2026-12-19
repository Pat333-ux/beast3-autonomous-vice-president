
export type OperationalHealth =
  | "HEALTHY"
  | "DEGRADED"
  | "CRITICAL"
  | "UNKNOWN";

export interface DepartmentOperationalMetrics {
  departmentId: string;
  departmentName: string;
  activeTasks: number;
  completedTasks: number;
  overdueTasks: number;
  failedTasks: number;
  performanceTarget?: number;
  performanceActual?: number;
}

export interface OperationalTaskMetrics {
  queued: number;
  ready: number;
  running: number;
  completed: number;
  failed: number;
  overdue: number;
  awaitingHumanReview: number;
}

export interface OperationalIncidentMetrics {
  open: number;
  investigating: number;
  escalated: number;
  critical: number;
  resolved: number;
}

export interface ServiceDeliveryMetrics {
  requestsReceived: number;
  requestsAssigned: number;
  requestsInProgress: number;
  requestsCompleted: number;
  requestsEscalated: number;
}

export interface OperationsDashboardSource {
  getDepartmentMetrics(): Promise<DepartmentOperationalMetrics[]>;
  getTaskMetrics(): Promise<OperationalTaskMetrics>;
  getIncidentMetrics(): Promise<OperationalIncidentMetrics>;
  getServiceDeliveryMetrics(): Promise<ServiceDeliveryMetrics>;
}

export interface OperationsDashboardSnapshot {
  generatedAt: string;
  health: OperationalHealth;
  departments: DepartmentOperationalMetrics[];
  tasks: OperationalTaskMetrics;
  incidents: OperationalIncidentMetrics;
  serviceDelivery: ServiceDeliveryMetrics;
  warnings: string[];
  sourceDataComplete: boolean;
}

export class OperationsDashboard {
  constructor(
    private readonly source: OperationsDashboardSource
  ) {}

  async generateSnapshot(): Promise<OperationsDashboardSnapshot> {
    const warnings: string[] = [];

    const results = await Promise.allSettled([
      this.source.getDepartmentMetrics(),
      this.source.getTaskMetrics(),
      this.source.getIncidentMetrics(),
      this.source.getServiceDeliveryMetrics()
    ]);

    const [
      departmentResult,
      taskResult,
      incidentResult,
      serviceResult
    ] = results;

    const departments = this.readValue(
      departmentResult,
      "Department metrics are unavailable.",
      warnings
    );

    const tasks = this.readValue(
      taskResult,
      "Task metrics are unavailable.",
      warnings
    );

    const incidents = this.readValue(
      incidentResult,
      "Incident metrics are unavailable.",
      warnings
    );

    const serviceDelivery = this.readValue(
      serviceResult,
      "Service delivery metrics are unavailable.",
      warnings
    );

    if (tasks?.failed) {
      warnings.push(`${tasks.failed} tasks have failed.`);
    }

    if (tasks?.overdue) {
      warnings.push(`${tasks.overdue} tasks are overdue.`);
    }

    if (tasks?.awaitingHumanReview) {
      warnings.push(
        `${tasks.awaitingHumanReview} tasks require human review.`
      );
    }

    if (incidents?.critical) {
      warnings.push(`${incidents.critical} critical incidents are open.`);
    }

    if (incidents?.escalated) {
      warnings.push(`${incidents.escalated} incidents have been escalated.`);
    }

    if (departments) {
      for (const department of departments) {
        if (department.overdueTasks > 0) {
          warnings.push(
            `${department.departmentName} has ${department.overdueTasks} overdue tasks.`
          );
        }

        if (
          department.performanceTarget !== undefined &&
          department.performanceActual !== undefined &&
          department.performanceActual < department.performanceTarget
        ) {
          warnings.push(
            `${department.departmentName} is below its configured performance target.`
          );
        }
      }
    }

    const sourceDataComplete = results.every(
      (result) => result.status === "fulfilled"
    );

    const health = this.calculateHealth(
      departments,
      tasks,
      incidents,
      sourceDataComplete
    );

    return {
      generatedAt: new Date().toISOString(),
      health,
      departments: departments ?? [],
      tasks: tasks ?? this.emptyTasks(),
      incidents: incidents ?? this.emptyIncidents(),
      serviceDelivery: serviceDelivery ?? this.emptyServiceDelivery(),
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
    departments: DepartmentOperationalMetrics[] | undefined,
    tasks: OperationalTaskMetrics | undefined,
    incidents: OperationalIncidentMetrics | undefined,
    sourceDataComplete: boolean
  ): OperationalHealth {
    if (!sourceDataComplete || !tasks || !incidents || !departments) {
      return "UNKNOWN";
    }

    if (
      incidents.critical > 0 ||
      tasks.failed > 10
    ) {
      return "CRITICAL";
    }

    if (
      incidents.escalated > 0 ||
      tasks.overdue > 0 ||
      tasks.awaitingHumanReview > 0 ||
      departments.some(
        (department) =>
          department.performanceTarget !== undefined &&
          department.performanceActual !== undefined &&
          department.performanceActual < department.performanceTarget
      )
    ) {
      return "DEGRADED";
    }

    return "HEALTHY";
  }

  private emptyTasks(): OperationalTaskMetrics {
    return {
      queued: 0,
      ready: 0,
      running: 0,
      completed: 0,
      failed: 0,
      overdue: 0,
      awaitingHumanReview: 0
    };
  }

  private emptyIncidents(): OperationalIncidentMetrics {
    return {
      open: 0,
      investigating: 0,
      escalated: 0,
      critical: 0,
      resolved: 0
    };
  }

  private emptyServiceDelivery(): ServiceDeliveryMetrics {
    return {
      requestsReceived: 0,
      requestsAssigned: 0,
      requestsInProgress: 0,
      requestsCompleted: 0,
      requestsEscalated: 0
    };
  }
}
