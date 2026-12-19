```typescript
import {
  initializeDatabase,
  closeDatabase,
  type DatabaseConnection,
} from "../database/connection.js";

import { DefectRepository } from "../database/defect-repository.js";
import { DefectService } from "../validation/defect-service.js";

export interface RegisteredServices {
  database: DatabaseConnection;
  defectRepository: DefectRepository;
  defectService: DefectService;
}

let registeredServices: RegisteredServices | undefined;
let registrationInProgress: Promise<RegisteredServices> | undefined;

function getPositiveInteger(
  value: string | undefined,
  fallback: number,
  variableName: string,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${variableName} must be a positive integer.`);
  }

  return parsed;
}

async function initializeServices(): Promise<RegisteredServices> {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString?.trim()) {
    throw new Error(
      "DATABASE_URL must be configured before registering services.",
    );
  }

  const database = initializeDatabase({
    connectionString,
    maxConnections: getPositiveInteger(
      process.env.DB_MAX_CONNECTIONS,
      10,
      "DB_MAX_CONNECTIONS",
    ),
    connectionTimeoutMillis: getPositiveInteger(
      process.env.DB_CONNECTION_TIMEOUT_MS,
      5000,
      "DB_CONNECTION_TIMEOUT_MS",
    ),
    idleTimeoutMillis: getPositiveInteger(
      process.env.DB_IDLE_TIMEOUT_MS,
      30000,
      "DB_IDLE_TIMEOUT_MS",
    ),
    statementTimeoutMillis: getPositiveInteger(
      process.env.DB_STATEMENT_TIMEOUT_MS,
      15000,
      "DB_STATEMENT_TIMEOUT_MS",
    ),
    applicationName: "beast3-autonomous-vice-president",
  });

  try {
    const health = await database.healthCheck();

    if (!health.connected) {
      throw new Error(
        `Database health check failed: ${health.error ?? "Unknown database error."}`,
      );
    }

    const defectRepository = new DefectRepository({
      database,
    });

    const defectService = new DefectService({
      repository: defectRepository,
    });

    return {
      database,
      defectRepository,
      defectService,
    };
  } catch (error) {
    await closeDatabase().catch((closeError) => {
      console.error(
        "Database cleanup after service registration failure failed:",
        closeError,
      );
    });

    throw error;
  }
}

export async function registerServices(): Promise<RegisteredServices> {
  if (registeredServices) {
    return registeredServices;
  }

  if (registrationInProgress) {
    return registrationInProgress;
  }

  registrationInProgress = initializeServices();

  try {
    registeredServices = await registrationInProgress;
    return registeredServices;
  } finally {
    registrationInProgress = undefined;
  }
}

export async function closeRegisteredServices(): Promise<void> {
  if (registrationInProgress) {
    try {
      await registrationInProgress;
    } catch {
      // Initialization failure already performs database cleanup.
    }
  }

  registeredServices = undefined;

  await closeDatabase();
}
```
