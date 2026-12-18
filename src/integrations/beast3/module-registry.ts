
export type ModuleLifecycle =
  | "PLANNED"
  | "REGISTERED"
  | "ACTIVE"
  | "SUSPENDED"
  | "RETIRED";

export type ModuleClassification =
  | "GOVERNANCE"
  | "EXECUTIVE"
  | "OPERATIONS"
  | "FINANCE"
  | "COMPLIANCE"
  | "SECURITY"
  | "PROGRAMS"
  | "INFRASTRUCTURE"
  | "OTHER";

export interface BeastModule {
  moduleId: string;
  name: string;
  description: string;
  version: string;
  repository: string;
  classification: ModuleClassification;
  lifecycle: ModuleLifecycle;
  owner: string;
  endpoint?: string;
  registeredAt: string;
  updatedAt: string;
}

export interface ModuleRegistration {
  moduleId: string;
  name: string;
  description: string;
  version: string;
  repository: string;
  classification: ModuleClassification;
  owner: string;
  endpoint?: string;
}

export interface ModuleRegistryConfig {
  enabled: boolean;
  allowedRepositories: string[];
  allowedClassifications: ModuleClassification[];
  maximumModules: number;
}

export interface RegistrySummary {
  total: number;
  active: number;
  registered: number;
  suspended: number;
  retired: number;
  planned: number;
}

const DEFAULT_CONFIG: ModuleRegistryConfig = {
  enabled: false,
  allowedRepositories: [],
  allowedClassifications: [
    "GOVERNANCE",
    "EXECUTIVE",
    "OPERATIONS",
    "FINANCE",
    "COMPLIANCE",
    "SECURITY",
    "PROGRAMS",
    "INFRASTRUCTURE",
    "OTHER"
  ],
  maximumModules: 1000
};

export class ModuleRegistry {
  private readonly config: ModuleRegistryConfig;

  private readonly modules = new Map<
    string,
    BeastModule
  >();

  constructor(
    config: Partial<ModuleRegistryConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    this.validateConfiguration();
  }

  register(
    registration: ModuleRegistration
  ): BeastModule {
    this.assertEnabled();
    this.validateRegistration(registration);

    if (this.modules.has(registration.moduleId)) {
      throw new Error(
        `Module already registered: ${registration.moduleId}`
      );
    }

    if (
      this.modules.size >= this.config.maximumModules
    ) {
      throw new Error(
        "Module registry capacity has been reached."
      );
    }

    const now = new Date().toISOString();

    const module: BeastModule = {
      ...registration,
      lifecycle: "REGISTERED",
      registeredAt: now,
      updatedAt: now
    };

    this.modules.set(module.moduleId, module);

    return { ...module };
  }

  get(
    moduleId: string
  ): BeastModule | undefined {
    const module = this.modules.get(moduleId);

    return module ? { ...module } : undefined;
  }

  list(filters: {
    lifecycle?: ModuleLifecycle;
    classification?: ModuleClassification;
    repository?: string;
  } = {}): BeastModule[] {
    return [...this.modules.values()]
      .filter((module) => {
        if (
          filters.lifecycle &&
          module.lifecycle !== filters.lifecycle
        ) {
          return false;
        }

        if (
          filters.classification &&
          module.classification !== filters.classification
        ) {
          return false;
        }

        if (
          filters.repository &&
          module.repository !== filters.repository
        ) {
          return false;
        }

        return true;
      })
      .map((module) => ({ ...module }));
  }

  activate(moduleId: string): BeastModule {
    return this.transition(
      moduleId,
      ["REGISTERED", "SUSPENDED"],
      "ACTIVE"
    );
  }

  suspend(moduleId: string): BeastModule {
    return this.transition(
      moduleId,
      ["ACTIVE", "REGISTERED"],
      "SUSPENDED"
    );
  }

  retire(moduleId: string): BeastModule {
    return this.transition(
      moduleId,
      ["REGISTERED", "ACTIVE", "SUSPENDED"],
      "RETIRED"
    );
  }

  updateVersion(
    moduleId: string,
    version: string
  ): BeastModule {
    const module = this.requireModule(moduleId);

    if (!this.isValidVersion(version)) {
      throw new Error("Invalid module version.");
    }

    if (module.lifecycle === "RETIRED") {
      throw new Error(
        "Retired modules cannot be updated."
      );
    }

    const updated: BeastModule = {
      ...module,
      version,
      updatedAt: new Date().toISOString()
    };

    this.modules.set(moduleId, updated);

    return { ...updated };
  }

  getSummary(): RegistrySummary {
    const modules = [...this.modules.values()];

    return {
      total: modules.length,
      active: this.count(modules, "ACTIVE"),
      registered: this.count(modules, "REGISTERED"),
      suspended: this.count(modules, "SUSPENDED"),
      retired: this.count(modules, "RETIRED"),
      planned: this.count(modules, "PLANNED")
    };
  }

  private transition(
    moduleId: string,
    allowedCurrent: ModuleLifecycle[],
    next: ModuleLifecycle
  ): BeastModule {
    this.assertEnabled();

    const module = this.requireModule(moduleId);

    if (!allowedCurrent.includes(module.lifecycle)) {
      throw new Error(
        `Invalid lifecycle transition: ${module.lifecycle} -> ${next}`
      );
    }

    const updated: BeastModule = {
      ...module,
      lifecycle: next,
      updatedAt: new Date().toISOString()
    };

    this.modules.set(moduleId, updated);

    return { ...updated };
  }

  private validateRegistration(
    registration: ModuleRegistration
  ): void {
    const requiredFields = [
      registration.moduleId,
      registration.name,
      registration.description,
      registration.version,
      registration.repository,
      registration.owner
    ];

    if (
      requiredFields.some(
        (value) =>
          typeof value !== "string" ||
          value.trim().length === 0
      )
    ) {
      throw new Error(
        "All required module registration fields must be provided."
      );
    }

    if (!this.isValidVersion(registration.version)) {
      throw new Error("Invalid module version.");
    }

    if (
      !this.config.allowedRepositories.includes(
        registration.repository
      )
    ) {
      throw new Error(
        "Module repository is not authorized."
      );
    }

    if (
      !this.config.allowedClassifications.includes(
        registration.classification
      )
    ) {
      throw new Error(
        "Module classification is not authorized."
      );
    }

    if (registration.endpoint) {
      const endpoint = new URL(registration.endpoint);

      if (
        endpoint.protocol !== "https:" &&
        endpoint.hostname !== "localhost"
      ) {
        throw new Error(
          "Module endpoints must use HTTPS outside localhost."
        );
      }
    }
  }

  private validateConfiguration(): void {
    if (
      !Number.isInteger(this.config.maximumModules) ||
      this.config.maximumModules < 1
    ) {
      throw new Error(
        "Maximum module capacity must be a positive integer."
      );
    }

    if (
      new Set(this.config.allowedRepositories).size !==
      this.config.allowedRepositories.length
    ) {
      throw new Error(
        "Allowed repositories must be unique."
      );
    }
  }

  private requireModule(
    moduleId: string
  ): BeastModule {
    const module = this.modules.get(moduleId);

    if (!module) {
      throw new Error(
        `Module not found: ${moduleId}`
      );
    }

    return module;
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "BEAST 3.0 module registry is disabled."
      );
    }
  }

  private isValidVersion(version: string): boolean {
    return /^v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(
      version
    );
  }

  private count(
    modules: BeastModule[],
    lifecycle: ModuleLifecycle
  ): number {
    return modules.filter(
      (module) => module.lifecycle === lifecycle
    ).length;
  }
}
