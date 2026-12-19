```typescript
import { closeDatabase } from "./database/connection.js";
import { startServer } from "./api/server.js";

import type { ServerRuntime } from "./api/server.js";

let runtime: ServerRuntime | undefined;
let shutdownStarted = false;

const SHUTDOWN_TIMEOUT_MS = 15_000;

async function closeHttpServer(): Promise<void> {
  if (!runtime) {
    return;
  }

  const server = runtime.server;

  await new Promise<void>((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }

      resolve();
    });

    const timeout = setTimeout(() => {
      server.closeAllConnections();
    }, SHUTDOWN_TIMEOUT_MS);

    timeout.unref();

    server.once("close", () => {
      clearTimeout(timeout);
    });
  });
}

async function shutdown(signal: string): Promise<void> {
  if (shutdownStarted) {
    return;
  }

  shutdownStarted = true;

  console.info(`Received ${signal}. Beginning graceful shutdown.`);

  try {
    await closeHttpServer();
    await closeDatabase();

    console.info("BEAST 3.0 server shutdown completed.");
    process.exitCode = 0;
  } catch (error) {
    console.error("Graceful shutdown failed:", error);
    process.exitCode = 1;
  }
}

async function start(): Promise<void> {
  try {
    runtime = await startServer();

    console.info(
      `BEAST 3.0 API listening at http://${runtime.host}:${runtime.port}`,
    );

    process.once("SIGINT", () => {
      void shutdown("SIGINT");
    });

    process.once("SIGTERM", () => {
      void shutdown("SIGTERM");
    });
  } catch (error) {
    console.error("BEAST 3.0 API startup failed:", error);
    process.exitCode = 1;
  }
}

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
  void shutdown("unhandledRejection");
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  void shutdown("uncaughtException");
});

void start();
```
