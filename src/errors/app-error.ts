
export type AppErrorCode =
  | "VALIDATION_ERROR"
  | "AUTHENTICATION_ERROR"
  | "AUTHORIZATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "DATABASE_ERROR"
  | "SERVICE_UNAVAILABLE"
  | "CONFIGURATION_ERROR"
  | "INTERNAL_ERROR";

export type AppErrorSeverity =
  | "low"
  | "medium"
  | "high"
  | "critical";

export interface AppErrorOptions {
  code: AppErrorCode;
  message: string;
  severity?: AppErrorSeverity;
  statusCode?: number;
  retryable?: boolean;
  cause?: unknown;
  metadata?: Record<string, string | number | boolean>;
}

export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly severity: AppErrorSeverity;
  readonly statusCode: number;
  readonly retryable: boolean;
  readonly metadata: Record<string, string | number | boolean>;

  constructor(options: AppErrorOptions) {
    super(options.message);

    this.name = "AppError";
    this.code = options.code;
    this.severity = options.severity ?? "medium";
    this.statusCode = options.statusCode ?? 500;
    this.retryable = options.retryable ?? false;
    this.metadata = options.metadata ?? {};

    if (options.cause !== undefined) {
      Object.defineProperty(this, "cause", {
        value: options.cause,
        configurable: true,
      });
    }

    Object.setPrototypeOf(this, new.target.prototype);
  }

  toSafeResponse(): {
    error: {
      code: AppErrorCode;
      message: string;
      retryable: boolean;
    };
  } {
    return {
      error: {
        code: this.code,
        message: this.message,
        retryable: this.retryable,
      },
    };
  }

  toLogRecord(): {
    name: string;
    code: AppErrorCode;
    severity: AppErrorSeverity;
    statusCode: number;
    retryable: boolean;
    message: string;
    timestamp: string;
    metadata: Record<string, string | number | boolean>;
  } {
    return {
      name: this.name,
      code: this.code,
      severity: this.severity,
      statusCode: this.statusCode,
      retryable: this.retryable,
      message: this.message,
      timestamp: new Date().toISOString(),
      metadata: this.metadata,
    };
  }
}

export function normalizeAppError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof Error) {
    return new AppError({
      code: "INTERNAL_ERROR",
      message: "An unexpected application error occurred.",
      severity: "high",
      statusCode: 500,
      cause: error,
    });
  }

  return new AppError({
    code: "INTERNAL_ERROR",
    message: "An unknown application error occurred.",
    severity: "high",
    statusCode: 500,
    cause: error,
  });
}
