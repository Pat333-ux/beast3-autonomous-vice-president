
import { Pool } from "pg";

import {
  DatabaseConfig,
} from "../database/database-config";

import { DefectRepository } from "../database/defect-repository";
import { DefectService } from "../validation/defect-service";

export interface RegisteredServices {
  database: Pool;
  defectRepository: DefectRepository;
  defectService: DefectService;
}

export interface RegisterServicesOptions {
  databaseConfig: DatabaseConfig;
}

export async function registerServices(
  options: RegisterServicesOptions
): Promise<RegisteredServices> {
  const database = new Pool({
    host: options.databaseConfig.host,
    port: options.databaseConfig.port,
    database: options.databaseConfig.database,
    user: options.databaseConfig.username,
    password: options.databaseConfig.password,
    ssl: options.databaseConfig.ssl,
    connectionTimeoutMillis:
      options.databaseConfig.connectionTimeoutMillis,
    max: options.databaseConfig.maxConnections,
  });

  try {
    await database.query("SELECT 1");

    const defectRepository = new DefectRepository({
      pool: database,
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
    await database.end();

    throw new Error(
      `BEAST service registration failed: ${
        error instanceof Error
          ? error.message
          : "Unknown database error"
      }`
    );
  }
}

export async function closeRegisteredServices(
  services: RegisteredServices
): Promise<void> {
  await services.database.end();
}
