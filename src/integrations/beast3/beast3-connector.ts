
export type Beast3ConnectionStatus =
  | "CONNECTED"
  | "DISCONNECTED"
  | "DEGRADED"
  | "UNAUTHORIZED";

export interface Beast3ModuleStatus {
  moduleId: string;
  moduleName: string;
  version: string;
  status: "ONLINE" | "OFFLINE" | "DEGRADED" | "UNKNOWN";
  lastHeartbeat: string | null;
  endpoint?: string;
}

export interface Beast3ConnectionConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey?: string;
  allowedModules: string[];
  requestTimeoutMs: number;
}

export interface Beast3HealthResponse {
  systemName: string;
  version: string;
  status: "HEALTHY" | "DEGRADED" | "UNAVAILABLE";
  timestamp: string;
  modules: Beast3ModuleStatus[];
}

export interface Beast3ConnectionResult {
  status: Beast3ConnectionStatus;
  checkedAt: string;
  systemName?: string;
  version?: string;
  moduleCount: number;
  healthyModules: number;
  message: string;
}

export class Beast3Connector {
  private readonly config: Beast3ConnectionConfig;

  private lastResult?: Beast3ConnectionResult;

  constructor(
    config: Partial<Beast3ConnectionConfig> = {}
  ) {
    this.config = {
      enabled: false,
      baseUrl: "",
      allowedModules: [],
      requestTimeoutMs: 10000,
      ...config
    };

    this.validateConfiguration();
  }

  async checkConnection(): Promise<Beast3ConnectionResult> {
    if (!this.config.enabled) {
      return this.recordResult({
        status: "DISCONNECTED",
        checkedAt: new Date().toISOString(),
        moduleCount: 0,
        healthyModules: 0,
        message: "BEAST 3.0 integration is disabled."
      });
    }

    if (!this.config.apiKey) {
      return this.recordResult({
        status: "UNAUTHORIZED",
        checkedAt: new Date().toISOString(),
        moduleCount: 0,
        healthyModules: 0,
        message: "API credentials are not configured."
      });
    }

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      this.config.requestTimeoutMs
    );

    try {
      const response = await fetch(
        `${this.config.baseUrl}/api/v1/health`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${this.config.apiKey}`,
            Accept: "application/json"
          },
          signal: controller.signal
        }
      );

      if (response.status === 401 ||
          response.status === 403) {
        return this.recordResult({
          status: "UNAUTHORIZED",
          checkedAt: new Date().toISOString(),
          moduleCount: 0,
          healthyModules: 0,
          message: "BEAST 3.0 rejected the integration credentials."
        });
      }

      if (!response.ok) {
        return this.recordResult({
          status: "DEGRADED",
          checkedAt: new Date().toISOString(),
          moduleCount: 0,
          healthyModules: 0,
          message: `Health endpoint returned HTTP ${response.status}.`
        });
      }

      const health = await response.json() as Beast3HealthResponse;

      this.validateHealthResponse(health);

      const authorizedModules = health.modules.filter(
        (module) =>
          this.config.allowedModules.includes(module.moduleId)
      );

      const healthyModules = authorizedModules.filter(
        (module) => module.status === "ONLINE"
      ).length;

      const allHealthy =
        health.status === "HEALTHY" &&
        authorizedModules.length > 0 &&
        healthyModules === authorizedModules.length;

      return this.recordResult({
        status: allHealthy ? "CONNECTED" : "DEGRADED",
        checkedAt: new Date().toISOString(),
        systemName: health.systemName,
        version: health.version,
        moduleCount: authorizedModules.length,
        healthyModules,
        message: allHealthy
          ? "BEAST 3.0 integration health check passed."
          : "BEAST 3.0 is reachable but one or more authorized modules are not healthy."
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.name === "AbortError"
            ? "BEAST 3.0 health check timed out."
            : error.message
          : "Unknown connection error.";

      return this.recordResult({
        status: "DISCONNECTED",
        checkedAt: new Date().toISOString(),
        moduleCount: 0,
        healthyModules: 0,
        message
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  getLastResult(): Beast3ConnectionResult | undefined {
    return this.lastResult
      ? { ...this.lastResult }
      : undefined;
  }

  isConnected(): boolean {
    return this.lastResult?.status === "CONNECTED";
  }

  private validateConfiguration(): void {
    if (
      !Number.isInteger(this.config.requestTimeoutMs) ||
      this.config.requestTimeoutMs < 1000 ||
      this.config.requestTimeoutMs > 60000
    ) {
      throw new Error(
        "Request timeout must be between 1000 and 60000 milliseconds."
      );
    }

    if (
      this.config.enabled &&
      !this.config.baseUrl.trim()
    ) {
      throw new Error(
        "A BEAST 3.0 base URL is required when integration is enabled."
      );
    }

    if (this.config.baseUrl) {
      const url = new URL(this.config.baseUrl);

      if (
        url.protocol !== "https:" &&
        url.hostname !== "localhost"
      ) {
        throw new Error(
          "BEAST 3.0 integration must use HTTPS outside localhost."
        );
      }
    }

    if (
      new Set(this.config.allowedModules).size !==
      this.config.allowedModules.length
    ) {
      throw new Error(
        "Allowed module identifiers must be unique."
      );
    }
  }

  private validateHealthResponse(
    health: Beast3HealthResponse
  ): void {
    if (
      !health ||
      typeof health.systemName !== "string" ||
      typeof health.version !== "string" ||
      !Array.isArray(health.modules)
    ) {
      throw new Error(
        "Invalid BEAST 3.0 health response."
      );
    }

    const validStatuses = [
      "HEALTHY",
      "DEGRADED",
      "UNAVAILABLE"
    ];

    if (!validStatuses.includes(health.status)) {
      throw new Error(
        "Invalid BEAST 3.0 health status."
      );
    }
  }

  private recordResult(
    result: Beast3ConnectionResult
  ): Beast3ConnectionResult {
    this.lastResult = result;
    return { ...result };
  }
}
