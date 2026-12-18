
export type IntegrationValidationStatus =
  | "PASSED"
  | "WARNING"
  | "FAILED";

export interface IntegrationDefinition {
  integrationId: string;
  name: string;
  enabled: boolean;
  endpoint?: string;
  credentialsConfigured: boolean;
  authorized: boolean;
  expectedVersion?: string;
  installedVersion?: string;
}

export interface IntegrationCheck {
  checkId: string;
  integrationId: string;
  name: string;
  status: IntegrationValidationStatus;
  message: string;
  checkedAt: string;
}

export interface IntegrationValidationReport {
  overallStatus: IntegrationValidationStatus;
  totalIntegrations: number;
  passed: number;
  warnings: number;
  failed: number;
  checks: IntegrationCheck[];
  generatedAt: string;
}

export interface IntegrationValidatorConfig {
  enabled: boolean;
  requireCredentials: boolean;
  requireAuthorization: boolean;
  requireHttps: boolean;
  allowLocalhost: boolean;
}

const DEFAULT_CONFIG: IntegrationValidatorConfig = {
  enabled: false,
  requireCredentials: true,
  requireAuthorization: true,
  requireHttps: true,
  allowLocalhost: true
};

export class Beast3IntegrationValidator {
  private readonly config: IntegrationValidatorConfig;

  constructor(
    config: Partial<IntegrationValidatorConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  validate(
    integrations: IntegrationDefinition[]
  ): IntegrationValidationReport {
    this.assertEnabled();

    const checks: IntegrationCheck[] = [];

    for (const integration of integrations) {
      checks.push(
        ...this.validateIntegration(integration)
      );
    }

    const passed = checks.filter(
      (check) => check.status === "PASSED"
    ).length;

    const warnings = checks.filter(
      (check) => check.status === "WARNING"
    ).length;

    const failed = checks.filter(
      (check) => check.status === "FAILED"
    ).length;

    const overallStatus: IntegrationValidationStatus =
      failed > 0
        ? "FAILED"
        : warnings > 0
          ? "WARNING"
          : "PASSED";

    return {
      overallStatus,
      totalIntegrations: integrations.length,
      passed,
      warnings,
      failed,
      checks,
      generatedAt: new Date().toISOString()
    };
  }

  private validateIntegration(
    integration: IntegrationDefinition
  ): IntegrationCheck[] {
    this.validateIdentity(integration);

    const checks: IntegrationCheck[] = [];

    if (!integration.enabled) {
      checks.push(
        this.createCheck(
          integration.integrationId,
          "integration-enabled",
          "Integration enabled",
          "WARNING",
          "Integration is disabled and will not be treated as operational."
        )
      );

      return checks;
    }

    checks.push(
      this.createCheck(
        integration.integrationId,
        "integration-enabled",
        "Integration enabled",
        "PASSED",
        "Integration is enabled."
      )
    );

    if (this.config.requireCredentials) {
      checks.push(
        this.createCheck(
          integration.integrationId,
          "credentials",
          "Credential configuration",
          integration.credentialsConfigured
            ? "PASSED"
            : "FAILED",
          integration.credentialsConfigured
            ? "Required credentials are configured."
            : "Required credentials are missing."
        )
      );
    }

    if (this.config.requireAuthorization) {
      checks.push(
        this.createCheck(
          integration.integrationId,
          "authorization",
          "Integration authorization",
          integration.authorized
            ? "PASSED"
            : "FAILED",
          integration.authorized
            ? "Integration is marked as authorized."
            : "Integration authorization is missing."
        )
      );
    }

    if (integration.endpoint) {
      checks.push(
        this.validateEndpoint(integration)
      );
    } else {
      checks.push(
        this.createCheck(
          integration.integrationId,
          "endpoint",
          "Integration endpoint",
          "WARNING",
          "No endpoint was supplied."
        )
      );
    }

    if (
      integration.expectedVersion &&
      integration.installedVersion
    ) {
      const compatible =
        integration.expectedVersion ===
        integration.installedVersion;

      checks.push(
        this.createCheck(
          integration.integrationId,
          "version",
          "Version compatibility",
          compatible ? "PASSED" : "WARNING",
          compatible
            ? "Installed version matches expected version."
            : "Installed version differs from expected version."
        )
      );
    }

    return checks;
  }

  private validateEndpoint(
    integration: IntegrationDefinition
  ): IntegrationCheck {
    try {
      const endpoint = new URL(
        integration.endpoint!
      );

      const isLocalhost =
        endpoint.hostname === "localhost" ||
        endpoint.hostname === "127.0.0.1" ||
        endpoint.hostname === "::1";

      if (
        this.config.requireHttps &&
        endpoint.protocol !== "https:" &&
        !(
          this.config.allowLocalhost &&
          isLocalhost &&
          endpoint.protocol === "http:"
        )
      ) {
        return this.createCheck(
          integration.integrationId,
          "endpoint",
          "Endpoint transport security",
          "FAILED",
          "Endpoint must use HTTPS outside permitted localhost development."
        );
      }

      if (
        endpoint.protocol !== "https:" &&
        endpoint.protocol !== "http:"
      ) {
        return this.createCheck(
          integration.integrationId,
          "endpoint",
          "Endpoint protocol",
          "FAILED",
          "Unsupported endpoint protocol."
        );
      }

      return this.createCheck(
        integration.integrationId,
        "endpoint",
        "Endpoint transport security",
        "PASSED",
        "Endpoint format and transport policy passed."
      );
    } catch {
      return this.createCheck(
        integration.integrationId,
        "endpoint",
        "Endpoint validation",
        "FAILED",
        "Endpoint is not a valid URL."
      );
    }
  }

  private validateIdentity(
    integration: IntegrationDefinition
  ): void {
    if (
      !integration.integrationId?.trim() ||
      !integration.name?.trim()
    ) {
      throw new Error(
        "Integration identifier and name are required."
      );
    }
  }

  private createCheck(
    integrationId: string,
    checkId: string,
    name: string,
    status: IntegrationValidationStatus,
    message: string
  ): IntegrationCheck {
    return {
      checkId: `${integrationId}:${checkId}`,
      integrationId,
      name,
      status,
      message,
      checkedAt: new Date().toISOString()
    };
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "BEAST 3.0 integration validation is disabled."
      );
    }
  }
}
