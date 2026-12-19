
import {
  Pool,
  PoolClient,
  PoolConfig,
  QueryResult,
  QueryResultRow
} from "pg";

export interface DatabaseConfiguration {
  connectionString: string;
  maxConnections?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
  statementTimeoutMillis?: number;
  applicationName?: string;
  ssl?: boolean;
}

export interface DatabaseHealth {
  connected: boolean;
  responseTimeMs: number;
  checkedAt: string;
  error?: string;
}

export type TransactionCallback<T> = (
  client: PoolClient
) => Promise<T>;

export class DatabaseConnection {
  private readonly pool: Pool;
  private closed = false;

  constructor(config: DatabaseConfiguration) {
    if (!config.connectionString?.trim()) {
      throw new Error(
        "DATABASE_URL is required to initialize PostgreSQL."
      );
    }

    const poolConfig: PoolConfig = {
      connectionString: config.connectionString,
      max: config.maxConnections ?? 10,
      idleTimeoutMillis: config.idleTimeoutMillis ?? 30000,
      connectionTimeoutMillis:
        config.connectionTimeoutMillis ?? 5000,
      statement_timeout:
        config.statementTimeoutMillis ?? 15000,
      application_name:
        config.applicationName ?? "beast3-autonomous-vice-president"
    };

    if (config.ssl) {
      poolConfig.ssl = {
        rejectUnauthorized: true
      };
    }

    this.pool = new Pool(poolConfig);

    this.pool.on("error", (error: Error) => {
      // Do not log connection strings or credentials.
      console.error(
        "Unexpected PostgreSQL pool error:",
        error.message
      );
    });
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("Database connection has been closed.");
    }
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = []
  ): Promise<QueryResult<T>> {
    this.assertOpen();

    if (!text.trim()) {
      throw new Error("SQL query cannot be empty.");
    }

    return this.pool.query<T>(text, values);
  }

  async transaction<T>(
    callback: TransactionCallback<T>
  ): Promise<T> {
    this.assertOpen();

    const client = await this.pool.connect();

    try {
      await client.query("BEGIN");

      const result = await callback(client);

      await client.query("COMMIT");

      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error(
          "Database transaction rollback failed:",
          rollbackError instanceof Error
            ? rollbackError.message
            : "Unknown rollback error"
        );
      }

      throw error;
    } finally {
      client.release();
    }
  }

  async healthCheck(): Promise<DatabaseHealth> {
    const startedAt = Date.now();

    try {
      await this.query("SELECT 1");

      return {
        connected: true,
        responseTimeMs: Date.now() - startedAt,
        checkedAt: new Date().toISOString()
      };
    } catch (error) {
      return {
        connected: false,
        responseTimeMs: Date.now() - startedAt,
        checkedAt: new Date().toISOString(),
        error:
          error instanceof Error
            ? error.message
            : "Database health check failed."
      };
    }
  }

  async getPoolStatistics(): Promise<{
    totalConnections: number;
    idleConnections: number;
    waitingRequests: number;
  }> {
    this.assertOpen();

    return {
      totalConnections: this.pool.totalCount,
      idleConnections: this.pool.idleCount,
      waitingRequests: this.pool.waitingCount
    };
  }

  async close(): Promise<void> {
    if (this.closed) return;

    this.closed = true;
    await this.pool.end();
  }
}

let databaseInstance: DatabaseConnection | null = null;

export function initializeDatabase(
  config?: DatabaseConfiguration
): DatabaseConnection {
  if (databaseInstance) {
    return databaseInstance;
  }

  const connectionString =
    config?.connectionString ??
    process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error(
      "DATABASE_URL environment variable is not configured."
    );
  }

  databaseInstance = new DatabaseConnection({
    connectionString,
    maxConnections: config?.maxConnections,
    idleTimeoutMillis: config?.idleTimeoutMillis,
    connectionTimeoutMillis:
      config?.connectionTimeoutMillis,
    statementTimeoutMillis:
      config?.statementTimeoutMillis,
    applicationName: config?.applicationName,
    ssl: config?.ssl
  });

  return databaseInstance;
}

export function getDatabase(): DatabaseConnection {
  if (!databaseInstance) {
    throw new Error(
      "Database has not been initialized. Call initializeDatabase() first."
    );
  }

  return databaseInstance;
}

export async function closeDatabase(): Promise<void> {
  if (!databaseInstance) return;

  const instance = databaseInstance;
  databaseInstance = null;

  await instance.close();
}
