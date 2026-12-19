
/**
 * BEAST 3.0
 * Executive Vice President Engine
 *
 * Phase 8 — PostgreSQL Transaction Manager
 *
 * Provides controlled database transactions for
 * coordinated executive decision operations.
 *
 * Uses a dedicated database connection for each
 * transaction.
 */

import type {
  IntegrationTransactionManager,
} from "./integration-contracts";

export interface PostgreSQLTransactionClient {
  query<T = unknown>(
    sql: string,
    parameters?: unknown[]
  ): Promise<{
    rows: T[];
    rowCount: number | null;
  }>;

  release(): void;
}

export interface PostgreSQLConnectionPool {
  connect(): Promise<PostgreSQLTransactionClient>;
}

export interface TransactionContext {
  readonly transactionId: string;

  query<T = unknown>(
    sql: string,
    parameters?: unknown[]
  ): Promise<{
    rows: T[];
    rowCount: number | null;
  }>;
}

export interface TransactionManagerOptions {
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
  generateTransactionId?: () => string;
}

export class TransactionManagerError extends Error {
  constructor(
    message: string,
    public readonly transactionId: string,
    public readonly operation:
      | "begin"
      | "execute"
      | "commit"
      | "rollback"
  ) {
    super(message);
    this.name = "TransactionManagerError";
  }
}

export class PostgreSQLTransactionManager
  implements IntegrationTransactionManager {

  private readonly statementTimeoutMs: number;
  private readonly lockTimeoutMs: number;
  private readonly generateTransactionId: () => string;

  constructor(
    private readonly pool: PostgreSQLConnectionPool,
    options: TransactionManagerOptions = {}
  ) {
    this.statementTimeoutMs =
      options.statementTimeoutMs ?? 30000;

    this.lockTimeoutMs =
      options.lockTimeoutMs ?? 10000;

    this.generateTransactionId =
      options.generateTransactionId ??
      (() => crypto.randomUUID());
  }

  async execute<T>(
    operation: (
      transaction: TransactionContext
    ) => Promise<T>
  ): Promise<T> {
    const transactionId =
      this.generateTransactionId();

    let client: PostgreSQLTransactionClient | undefined;
    let transactionStarted = false;

    try {
      client = await this.pool.connect();

      await client.query("BEGIN");
      transactionStarted = true;

      await client.query(
        "SET LOCAL statement_timeout = $1",
        [this.statementTimeoutMs]
      );

      await client.query(
        "SET LOCAL lock_timeout = $1",
        [this.lockTimeoutMs]
      );

      const context: TransactionContext = {
        transactionId,

        query: <R = unknown>(
          sql: string,
          parameters?: unknown[]
        ) => client!.query<R>(sql, parameters),
      };

      const result = await operation(context);

      await client.query("COMMIT");
      transactionStarted = false;

      return result;
    } catch (error) {
      if (transactionStarted && client) {
        try {
          await client.query("ROLLBACK");
        } catch {
          throw new TransactionManagerError(
            "Transaction failed and rollback could not be confirmed.",
            transactionId,
            "rollback"
          );
        }
      }

      if (error instanceof TransactionManagerError) {
        throw error;
      }

      throw new TransactionManagerError(
        error instanceof Error
          ? error.message
          : "Database transaction failed.",
        transactionId,
        transactionStarted ? "execute" : "begin"
      );
    } finally {
      client?.release();
    }
  }
}
