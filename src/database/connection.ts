```typescript
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

export interface DatabaseConfiguration {
  connectionString: string;
  maxConnections?: number;
  connectionTimeoutMillis?: number;
  idleTimeoutMillis?: number;
  statementTimeoutMillis?: number;
  applicationName?: string;
  ssl?: boolean;
}

export interface DatabaseHealth {
  connected: boolean;
  latencyMs: number;
  timestamp: string;
  error?: string;
}

export interface DatabaseStatistics {
  totalCount: number;
  idleCount: number;
  waitingCount: number;
}

export class DatabaseConnection {
  private readonly pool: Pool;
  private closed = false;

  constructor(configuration: DatabaseConfiguration) {
    if (!configuration.connectionString?.trim()) {
      throw new Error("DATABASE_URL is required.");
    }

    const isProduction = process.env.NODE_ENV === "production";

    this.pool = new Pool({
      connectionString: configuration.connectionString,
      max: configuration.maxConnections ?? 10,
      connectionTimeoutMillis:
        configuration.connectionTimeoutMillis ?? 5000,
      idleTimeoutMillis: configuration.idleTimeoutMillis ?? 30000,
      statement_timeout:
        configuration.statementTimeoutMillis ?? 15000,
      application_name:
        configuration.applicationName ??
        "beast3-autonomous-vice-president",
      ssl: configuration.ssl ?? (
        isProduction ? { rejectUnauthorized: true } : false
      ),
    });

    this.pool.on("error", (error) => {
      console.error("Unexpected idle PostgreSQL client error:", error);
    });
  }

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    values: unknown[] = [],
  ): Promise<QueryResult<T>> {
    this.assertOpen();
    return this.pool.query<T>(text, values);
  }

  async transaction<T>(
    callback: (client: PoolClient) => Promise<T>,
  ): Promise<T> {
    this.assertOpen();

    const client = await this.pool.connect();

    try {
      await client.query("BEGIN");

      const result = await callback(client);

      await client.query("COMMIT");

      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch((rollbackError) => {
        console.error("Database transaction rollback failed:", rollbackError);
      });

      throw error;
    } finally {
      client.release();
    }
  }

  async healthCheck(): Promise<DatabaseHealth> {
    this.assertOpen();

    const startedAt = Date.now();

    try {
      await this.pool.query("SELECT 1");

      return {
        connected: true,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      };
    } catch (error) {
      return {
        connected: false,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
        error:
          error instanceof Error
            ? error.message
            : "Unknown database health-check error.",
      };
    }
  }

  getStatistics(): DatabaseStatistics {
    this.assertOpen();

    return {
      totalCount: this.pool.totalCount,
      idleCount: this.pool.idleCount,
      waitingCount: this.pool.waitingCount,
    };
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }

    this.closed = true;
    await this.pool.end();
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error("Database connection is closed.");
    }
  }
}

let databaseInstance: DatabaseConnection | undefined;

export function initializeDatabase(
  configuration?: DatabaseConfiguration,
): DatabaseConnection {
  if (databaseInstance) {
    return databaseInstance;
  }

  const connectionString =
    configuration?.connectionString ??
    process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL environment variable is required.");
  }

  databaseInstance = new DatabaseConnection({
    ...configuration,
    connectionString,
  });

  return databaseInstance;
}

export function getDatabase(): DatabaseConnection {
  if (!databaseInstance) {
    throw new Error(
      "Database has not been initialized. Call initializeDatabase() first.",
    );
  }

  return databaseInstance;
}

export async function closeDatabase(): Promise<void> {
  const instance = databaseInstance;

  if (!instance) {
    return;
  }

  databaseInstance = undefined;

  await instance.close();
}
```
