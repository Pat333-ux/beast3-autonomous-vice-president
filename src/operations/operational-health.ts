export type HealthStatus =
  | "HEALTHY"
  | "DEGRADED"
  | "UNHEALTHY"
  | "UNKNOWN";

export interface ComponentHealth {
  componentId: string;
  componentName: string;
  status: HealthStatus;
  checkedAt: string;
  responseTimeMs?: number;
  message?: string;
  critical: boolean;
}

export interface OperationalHealthReport {
  overallStatus: HealthStatus;
  generatedAt: string;
  totalComponents: number;
  healthyComponents: number;
  degradedComponents: number;
  unhealthyComponents: number;
  unknownComponents: number;
  criticalFailures: string[];
  components: ComponentHealth[];
}

export class OperationalHealth {
  private components = new Map<string, ComponentHealth>();

  registerComponent(
    componentId: string,
    componentName: string,
    critical: boolean
  ): ComponentHealth {
    if (!componentId.trim() || !componentName.trim()) {
      throw new Error("Component ID and name are required.");
    }

    if (this.components.has(componentId)) {
      throw new Error(`Component already registered: ${componentId}`);
    }

    const component: ComponentHealth = {
      componentId,
      componentName,
      status: "UNKNOWN",
      checkedAt: new Date().toISOString(),
      critical
    };

    this.components.set(componentId, component);

    return structuredClone(component);
  }

  updateHealth(
    componentId: string,
    status: HealthStatus,
    message?: string,
    responseTimeMs?: number
  ): ComponentHealth {
    const component = this.requireComponent(componentId);

    if (
      responseTimeMs !== undefined &&
      (!Number.isFinite(responseTimeMs) || responseTimeMs < 0)
    ) {
      throw new Error("Response time must be a non-negative number.");
    }

    component.status = status;
    component.message = message;
    component.responseTimeMs = responseTimeMs;
    component.checkedAt = new Date().toISOString();

    return structuredClone(component);
  }

  getComponentHealth(
    componentId: string
  ): ComponentHealth | undefined {
    const component = this.components.get(componentId);

    return component ? structuredClone(component) : undefined;
  }

  listComponents(): ComponentHealth[] {
    return Array.from(this.components.values()).map((component) =>
      structuredClone(component)
    );
  }

  generateReport(): OperationalHealthReport {
    const components = this.listComponents();

    const healthy = components.filter(
      (item) => item.status === "HEALTHY"
    ).length;

    const degraded = components.filter(
      (item) => item.status === "DEGRADED"
    ).length;

    const unhealthy = components.filter(
      (item) => item.status === "UNHEALTHY"
    ).length;

    const unknown = components.filter(
      (item) => item.status === "UNKNOWN"
    ).length;

    const criticalFailures = components
      .filter(
        (item) =>
          item.critical &&
          (item.status === "UNHEALTHY" || item.status === "UNKNOWN")
      )
      .map((item) => item.componentName);

    return {
      overallStatus: this.calculateOverallStatus(components),
      generatedAt: new Date().toISOString(),
      totalComponents: components.length,
      healthyComponents: healthy,
      degradedComponents: degraded,
      unhealthyComponents: unhealthy,
      unknownComponents: unknown,
      criticalFailures,
      components
    };
  }

  isSafeForRoutineOperations(): boolean {
    const components = this.listComponents();

    if (components.length === 0) {
      return false;
    }

    return components.every(
      (component) =>
        !component.critical || component.status === "HEALTHY"
    );
  }

  private calculateOverallStatus(
    components: ComponentHealth[]
  ): HealthStatus {
    if (components.length === 0) {
      return "UNKNOWN";
    }

    if (
      components.some(
        (item) =>
          item.critical &&
          (item.status === "UNHEALTHY" || item.status === "UNKNOWN")
      )
    ) {
      return "UNHEALTHY";
    }

    if (components.some((item) => item.status === "UNHEALTHY")) {
      return "UNHEALTHY";
    }

    if (components.some((item) => item.status === "UNKNOWN")) {
      return "UNKNOWN";
    }

    if (components.some((item) => item.status === "DEGRADED")) {
      return "DEGRADED";
    }

    return "HEALTHY";
  }

  private requireComponent(componentId: string): ComponentHealth {
    const component = this.components.get(componentId);

    if (!component) {
      throw new Error(`Component not registered: ${componentId}`);
    }

    return component;
  }
}
