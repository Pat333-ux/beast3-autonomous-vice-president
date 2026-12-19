
export type ApplicationStatus =
  | "created"
  | "starting"
  | "running"
  | "stopping"
  | "stopped"
  | "failed";

export interface ApplicationService {
  name: string;
  start?: () => Promise<void>;
  stop?: () => Promise<void>;
  healthCheck?: () => Promise<ServiceHealth>;
}

export interface ServiceHealth {
  healthy: boolean;
  message?: string;
  checkedAt?: string;
}

export interface ApplicationHealth {
  application: string;
  status: ApplicationStatus;
  healthy: boolean;
  checkedAt: string;
  services: Record<string, ServiceHealth>;
}

export interface ApplicationOptions {
  name?: string;
  version?: string;
}

export class BeastApplication {
  readonly name: string;
  readonly version: string;

  private status: ApplicationStatus = "created";
  private readonly services = new Map<string, ApplicationService>();
  private readonly startedServices: ApplicationService[] = [];

  constructor(options: ApplicationOptions = {}) {
    this.name = options.name ?? "BEAST 3.0 Autonomous Vice President";
    this.version = options.version ?? "1.0.0";
  }

  getStatus(): ApplicationStatus {
    return this.status;
  }

  registerService(service: ApplicationService): void {
    if (this.status !== "created" && this.status !== "stopped") {
      throw new Error(
        "Services can only be registered before startup or after shutdown.",
      );
    }

    if (!service.name.trim()) {
      throw new Error("Service name is required.");
    }

    if (this.services.has(service.name)) {
      throw new Error(
        `Service "${service.name}" is already registered.`,
      );
    }

    this.services.set(service.name, service);
  }

  async start(): Promise<void> {
    if (this.status === "running") {
      return;
    }

    if (this.status !== "created" && this.status !== "stopped") {
      throw new Error(
        `Cannot start application while status is "${this.status}".`,
      );
    }

    this.status = "starting";
    this.startedServices.length = 0;

    try {
      for (const service of this.services.values()) {
        if (service.start) {
          await service.start();
        }

        this.startedServices.push(service);
      }

      this.status = "running";
    } catch (error) {
      this.status = "failed";

      await this.stopStartedServices();

      throw new Error(
        `Application startup failed: ${this.getErrorMessage(error)}`,
      );
    }
  }

  async stop(): Promise<void> {
    if (this.status === "stopped") {
      return;
    }

    if (this.status !== "running" && this.status !== "failed") {
      throw new Error(
        `Cannot stop application while status is "${this.status}".`,
      );
    }

    this.status = "stopping";

    const shutdownErrors = await this.stopStartedServices();

    this.status = shutdownErrors.length > 0 ? "failed" : "stopped";

    if (shutdownErrors.length > 0) {
      throw new Error(
        `Application shutdown encountered errors: ${shutdownErrors.join("; ")}`,
      );
    }
  }

  async healthCheck(): Promise<ApplicationHealth> {
    const serviceResults: Record<string, ServiceHealth> = {};

    for (const service of this.services.values()) {
      if (!service.healthCheck) {
        serviceResults[service.name] = {
          healthy: false,
          message: "No health-check implementation is registered.",
          checkedAt: new Date().toISOString(),
        };

        continue;
      }

      try {
        serviceResults[service.name] =
          await service.healthCheck();
      } catch (error) {
        serviceResults[service.name] = {
          healthy: false,
          message: this.getErrorMessage(error),
          checkedAt: new Date().toISOString(),
        };
      }
    }

    const servicesHealthy = Object.values(serviceResults).every(
      (result) => result.healthy,
    );

    return {
      application: this.name,
      status: this.status,
      healthy:
        this.status === "running" &&
        servicesHealthy,
      checkedAt: new Date().toISOString(),
      services: serviceResults,
    };
  }

  getRegisteredServices(): string[] {
    return Array.from(this.services.keys());
  }

  private async stopStartedServices(): Promise<string[]> {
    const errors: string[] = [];

    for (const service of [...this.startedServices].reverse()) {
      try {
        if (service.stop) {
          await service.stop();
        }
      } catch (error) {
        errors.push(
          `${service.name}: ${this.getErrorMessage(error)}`,
        );
      }
    }

    this.startedServices.length = 0;

    return errors;
  }

  private getErrorMessage(error: unknown): string {
    return error instanceof Error
      ? error.message
      : String(error);
  }
}
