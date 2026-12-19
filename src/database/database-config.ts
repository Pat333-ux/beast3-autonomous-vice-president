
export interface DatabaseConfig {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  ssl: boolean;
  connectionTimeoutMillis: number;
  maxConnections: number;
}

export interface DatabaseConfigOptions {
  environment?: Record<string, string | undefined>;
  production?: boolean;
}

export class DatabaseConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatabaseConfigurationError";
  }
}

function parsePositiveInteger(
  value: string | undefined,
  fallback: number,
  variableName: string,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new DatabaseConfigurationError(
      `${variableName} must be a positive integer.`,
    );
  }

  return parsed;
}

function parseBoolean(
  value: string | undefined,
  fallback: boolean,
  variableName: string,
): boolean {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const normalized = value.trim().toLowerCase();

  if (normalized === "true") {
    return true;
  }

  if (normalized === "false") {
    return false;
  }

  throw new DatabaseConfigurationError(
    `${variableName} must be true or false.`,
  );
}

export function loadDatabaseConfig(
  options: DatabaseConfigOptions = {},
): DatabaseConfig {
  const environment =
    options.environment ??
    (typeof process !== "undefined" ? process.env : {});

  const production =
    options.production ??
    environment.NODE_ENV === "production";

  const host = environment.DB_HOST?.trim();
  const database = environment.DB_NAME?.trim();
  const username = environment.DB_USER?.trim();
  const password = environment.DB_PASSWORD;

  if (!host) {
    throw new DatabaseConfigurationError(
      "DB_HOST is required.",
    );
  }

  if (!database) {
    throw new DatabaseConfigurationError(
      "DB_NAME is required.",
    );
  }

  if (!username) {
    throw new DatabaseConfigurationError(
      "DB_USER is required.",
    );
  }

  if (!password) {
    throw new DatabaseConfigurationError(
      "DB_PASSWORD is required.",
    );
  }

  const ssl = parseBoolean(
    environment.DB_SSL,
    production,
    "DB_SSL",
  );

  if (production && !ssl) {
    throw new DatabaseConfigurationError(
      "Database SSL must be enabled in production.",
    );
  }

  return {
    host,
    port: parsePositiveInteger(
      environment.DB_PORT,
      5432,
      "DB_PORT",
    ),
    database,
    username,
    password,
    ssl,
    connectionTimeoutMillis: parsePositiveInteger(
      environment.DB_CONNECTION_TIMEOUT_MS,
      5000,
      "DB_CONNECTION_TIMEOUT_MS",
    ),
    maxConnections: parsePositiveInteger(
      environment.DB_MAX_CONNECTIONS,
      10,
      "DB_MAX_CONNECTIONS",
    ),
  };
}

export function getSafeDatabaseConfigSummary(
  config: DatabaseConfig,
): Omit<DatabaseConfig, "password" | "username"> & {
  usernameConfigured: boolean;
  passwordConfigured: boolean;
} {
  return {
    host: config.host,
    port: config.port,
    database: config.database,
    ssl: config.ssl,
    connectionTimeoutMillis: config.connectionTimeoutMillis,
    maxConnections: config.maxConnections,
    usernameConfigured: Boolean(config.username),
    passwordConfigured: Boolean(config.password),
  };
}
