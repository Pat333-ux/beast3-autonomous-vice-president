
import { createServer, Server } from "http";
import { createApp } from "./api/server";

const SERVICE_NAME = "BEAST 3.0 Autonomous Vice President";

const PORT = Number(process.env.PORT ?? 3000);
const HOST = process.env.HOST ?? "0.0.0.0";
const SHUTDOWN_TIMEOUT_MS = Number(
  process.env.SHUTDOWN_TIMEOUT_MS ?? 15000
);

let server: Server | undefined;
let shuttingDown = false;

function validateEnvironment(): void {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }

  if (
    !Number.isInteger(SHUTDOWN_TIMEOUT_MS) ||
    SHUTDOWN_TIMEOUT_MS < 1000
  ) {
    throw new Error(
      "SHUTDOWN_TIMEOUT_MS must be at least 1000 milliseconds."
    );
  }

  if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = "development";
  }
}

function log(
  level: "INFO" | "WARN" | "ERROR",
  message: string
): void {
  const record = {
    timestamp: new Date().toISOString(),
    service: SERVICE_NAME,
    level,
    message
  };

  const output = JSON.stringify(record);

  if (level === "ERROR") {
    process.stderr.write(`${output}\n`);
  } else {
    process.stdout.write(`${output}\n`);
  }
}

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;

  shuttingDown = true;

  log("WARN", `Shutdown requested: ${signal}`);

  if (!server) {
    process.exitCode = 0;
    return;
  }

  const forceExitTimer = setTimeout(() => {
    log("ERROR", "Graceful shutdown timed out.");
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);

  forceExitTimer.unref();

  server.close(async error => {
    if (error) {
      log("ERROR", `HTTP server shutdown failed: ${error.message}`);
      process.exitCode = 1;
      clearTimeout(forceExitTimer);
      return;
    }

    try {
      const { closeDatabase } = await import("./database/connection");
      await closeDatabase();

      clearTimeout(forceExitTimer);

      log("INFO", "Database connections closed.");
      log("INFO", "Application shutdown completed.");

      process.exitCode = 0;
    } catch (shutdownError) {
      clearTimeout(forceExitTimer);

      log(
        "ERROR",
        `Shutdown cleanup failed: ${
          shutdownError instanceof Error
            ? shutdownError.message
            : "Unknown error"
        }`
      );

      process.exitCode = 1;
    }
  });

  server.closeIdleConnections?.();
}

async function start(): Promise<void> {
  validateEnvironment();

  const app = createApp();

  server = createServer(app);

  server.listen(PORT, HOST, () => {
    log(
      "INFO",
      `Application listening on ${HOST}:${PORT}`
    );

    log("INFO", `Environment: ${process.env.NODE_ENV}`);
    log("INFO", "Automatic executive authority remains policy-controlled.");
  });

  server.on("error", error => {
    log("ERROR", `HTTP server error: ${error.message}`);
    process.exitCode = 1;
  });
}

process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});

process.on("unhandledRejection", reason => {
  log(
    "ERROR",
    `Unhandled promise rejection: ${
      reason instanceof Error ? reason.message : String(reason)
    }`
  );

  void shutdown("UNHANDLED_REJECTION");
});

process.on("uncaughtException", error => {
  log("ERROR", `Uncaught exception: ${error.message}`);

  void shutdown("UNCAUGHT_EXCEPTION").finally(() => {
    process.exitCode = 1;
  });
});

void start().catch(error => {
  log(
    "ERROR",
    `Application startup failed: ${
      error instanceof Error ? error.message : "Unknown error"
    }`
  );

  process.exitCode = 1;
});
