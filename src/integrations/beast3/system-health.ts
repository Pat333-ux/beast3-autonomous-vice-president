
export type HealthStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "UNAVAILABLE"
  | "UNKNOWN";

export type HealthSeverity =
  | "INFO"
  | "WARNING"
  | "CRITICAL";

export interface ComponentHealth {
  componentId: string;
  componentName: string;
  status: HealthStatus;
  responseTimeMs: number | null;
  lastCheckedAt: string;
  message: string;
}

export interface HealthAlert {
  alertId: string;
  componentId: string;
  severity: HealthSeverity;
  message: string;
  createdAt: string;
}

export interface SystemHealthReport {
  systemName: string;
  overallStatus: HealthStatus;
  componentsChecked: number;
  healthyComponents: number;
  degradedComponents: number;
  unavailableComponents: number;
  unknownComponents: number;
  alerts: HealthAlert[];
  generatedAt: string;
}

export interface SystemHealthConfig {
  enabled: boolean;
  maximumResponseTimeMs: number;
  warningResponseTimeMs: number;
  criticalFailureThreshold: number;
}

const DEFAULT_CONFIG: SystemHealthConfig = {
  enabled: false,
  maximumResponseTimeMs: 10000,
  warningResponseTimeMs: 3000,
  criticalFailureThreshold: 1
};

export class Beast3SystemHealth {
  private readonly config: SystemHealthConfig;

  private readonly components = new Map<
    string,
    ComponentHealth
  >();

  private readonly alerts = new Map<
    string,
    HealthAlert
  >();

  constructor(
    config: Partial<SystemHealthConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    this.validateConfiguration();
  }

  recordComponentHealth(
    input: Omit<ComponentHealth, "lastCheckedAt">
  ): ComponentHealth {
    this.assertEnabled();

    if (!input.componentId.trim()) {
      throw new Error(
        "Component identifier is required."
      );
    }

    if (!input.componentName.trim()) {
      throw new Error(
        "Component name is required."
      );
    }

    if (
      input.responseTimeMs !== null &&
      (
        !Number.isFinite(input.responseTimeMs) ||
        input.responseTimeMs < 0
      )
    ) {
      throw new Error(
        "Response time must be a non-negative number or null."
      );
    }

    const normalized = this.normalizeStatus(input);

    const component: ComponentHealth = {
      ...input,
      status: normalized,
      lastCheckedAt: new Date().toISOString()
    };

    this.components.set(
      component.componentId,
      component
    );

    this.evaluateComponentAlert(component);

    return { ...component };
  }

  getComponent(
    componentId: string
  ): ComponentHealth | undefined {
    const component = this.components.get(componentId);

    return component
      ? { ...component }
      : undefined;
  }

  listComponents(): ComponentHealth[] {
    return [...this.components.values()].map(
      (component) => ({ ...component })
    );
  }

  listAlerts(): HealthAlert[] {
    return [...this.alerts.values()].map(
      (alert) => ({ ...alert })
    );
  }

  generateReport(): SystemHealthReport {
    this.assertEnabled();

    const components = [...this.components.values()];

    const healthyComponents = this.count(
      components,
      "HEALTHY"
    );

    const degradedComponents = this.count(
      components,
      "DEGRADED"
    );

    const unavailableComponents = this.count(
      components,
      "UNAVAILABLE"
    );

    const unknownComponents = this.count(
      components,
      "UNKNOWN"
    );

    const overallStatus = this.determineOverallStatus(
      components,
      unavailableComponents,
      degradedComponents,
      unknownComponents
    );

    return {
      systemName: "BEAST System 3.0",
      overallStatus,
      componentsChecked: components.length,
      healthyComponents,
      degradedComponents,
      unavailableComponents,
      unknownComponents,
      alerts: this.listAlerts(),
      generatedAt: new Date().toISOString()
    };
  }

  clearResolvedAlert(
    alertId: string
  ): boolean {
    this.assertEnabled();

    return this.alerts.delete(alertId);
  }

  private normalizeStatus(
    input: Omit<ComponentHealth, "lastCheckedAt">
  ): HealthStatus {
    if (input.status === "UNKNOWN") {
      return "UNKNOWN";
    }

    if (input.status === "UNAVAILABLE") {
      return "UNAVAILABLE";
    }

    if (
      input.responseTimeMs !== null &&
      input.responseTimeMs >
        this.config.maximumResponseTimeMs
    ) {
      return "UNAVAILABLE";
    }

    if (
      input.status === "DEGRADED" ||
      (
        input.responseTimeMs !== null &&
        input.responseTimeMs >
          this.config.warningResponseTimeMs
      )
    ) {
      return "DEGRADED";
    }

    return input.status;
  }

  private evaluateComponentAlert(
    component: ComponentHealth
  ): void {
    const alertId = `health:${component.componentId}`;

    if (
      component.status === "HEALTHY"
    ) {
      this.alerts.delete(alertId);
      return;
    }

    let severity: HealthSeverity;

    if (component.status === "UNAVAILABLE") {
      severity = "CRITICAL";
    } else if (component.status === "UNKNOWN") {
      severity = "WARNING";
    } else {
      severity = "WARNING";
    }

    this.alerts.set(alertId, {
      alertId,
      componentId: component.componentId,
      severity,
      message: component.message,
      createdAt: new Date().toISOString()
    });
  }

  private determineOverallStatus(
    components: ComponentHealth[],
    unavailable: number,
    degraded: number,
    unknown: number
  ): HealthStatus {
    if (components.length === 0) {
      return "UNKNOWN";
    }

    if (
      unavailable >=
      this.config.criticalFailureThreshold
    ) {
      return "UNAVAILABLE";
    }

    if (unavailable > 0 || degraded > 0 || unknown > 0) {
      return "DEGRADED";
    }

    return "HEALTHY";
  }

  private count(
    components: ComponentHealth[],
    status: HealthStatus
  ): number {
    return components.filter(
      (component) => component.status === status
    ).length;
  }

  private validateConfiguration(): void {
    if (
      !Number.isFinite(
        this.config.maximumResponseTimeMs
      ) ||
      !Number.isFinite(
        this.config.warningResponseTimeMs
      ) ||
      this.config.maximumResponseTimeMs <= 0 ||
      this.config.warningResponseTimeMs < 0 ||
      this.config.warningResponseTimeMs >=
        this.config.maximumResponseTimeMs
    ) {
      throw new Error(
        "Invalid system health response-time thresholds."
      );
    }

    if (
      !Number.isInteger(
        this.config.criticalFailureThreshold
      ) ||
      this.config.criticalFailureThreshold < 1
    ) {
      throw new Error(
        "Critical failure threshold must be a positive integer."
      );
    }
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "BEAST 3.0 system health monitoring is disabled."
      );
    }
  }
}
