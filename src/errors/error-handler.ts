
import {
  AppError,
  AppErrorSeverity,
  normalizeAppError,
} from "./app-error";

export interface ErrorLogRecord {
  name: string;
  code: string;
  severity: AppErrorSeverity;
  statusCode: number;
  retryable: boolean;
  message: string;
  timestamp: string;
  metadata: Record<string, string | number | boolean>;
}

export interface ErrorLogger {
  log(record: ErrorLogRecord): void | Promise<void>;
}

export interface ErrorHandlerOptions {
  logger: ErrorLogger;
}

export interface HandledError {
  statusCode: number;
  body: {
    error: {
      code: string;
      message: string;
      retryable: boolean;
    };
  };
}

export class ApplicationErrorHandler {
  private readonly logger: ErrorLogger;

  constructor(options: ErrorHandlerOptions) {
    this.logger = options.logger;
  }

  async handle(error: unknown): Promise<HandledError> {
    const appError: AppError = normalizeAppError(error);

    const logRecord = appError.toLogRecord();

    try {
      await this.logger.log(logRecord);
    } catch {
      // Logging failures must not expose internal error details
      // or prevent the application from returning a safe response.
    }

    return {
      statusCode: appError.statusCode,
      body: appError.toSafeResponse(),
    };
  }
}

export function createConsoleErrorLogger(): ErrorLogger {
  return {
    log(record: ErrorLogRecord): void {
      const output = {
        event: "BEAST_APPLICATION_ERROR",
        ...record,
      };

      if (
        record.severity === "critical" ||
        record.severity === "high"
      ) {
        console.error(JSON.stringify(output));
        return;
      }

      console.warn(JSON.stringify(output));
    },
  };
}
