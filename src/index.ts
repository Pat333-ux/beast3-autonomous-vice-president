```typescript
import type { Server } from "node:http";
import { closeRegisteredServices, registerServices } from "./services/register-services.js";
import { startServer, type ServerRuntime } from "./api/server.js";

const SHUTDOWN_TIMEOUT_MS = 15_000;

let runtime: ServerRuntime | undefined;
let servicesInitialized = false;
let shutdownStarted = false;

interface ClosableRuntime {
  close?: (callback: (error?: Error) => void) => void;
  server?: Server;
}

function getHttpServer(value: ServerRuntime): Server | undefined {
  const candidate = value as unknown as ClosableRuntime;

  if (candidate.server) {
    return candidate.server;
  }

  if (typeof candidate.close === "function") {
    return value as unknown as Server;
  }

  return undefined;
}

async function closeHttpServer(): Promise<void> {
  if (!runtime) {
    return;
  }

  const server = getHttpServer(runtime);

  if (!server) {
    console.error(
      "HTTP server shutdown could not be completed: no closeable server was exposed."
    );
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.closeAllConnections();
      reject(new Error("HTTP server shutdown timed out."));
    }, SHUTDOWN_TIMEOUT_MS);

    timeout.unref();

    server.close((error) => {
      clearTimeout(timeout);

      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });

  runtime = undefined;
}

async function shutdown(reason: string): Promise<void> {
  if (shutdownStarted) {
    return;
  }

  shutdownStarted = true;
  console.info(`Shutdown requested: ${reason}`);

  let shutdownFailed = false;

  try {
    await closeHttpServer();
  } catch (error) {
    shutdownFailed = true;
    console.error("HTTP server shutdown failed:", error);
  }

  if (servicesInitialized) {
    try {
      await closeRegisteredServices();
      servicesInitialized = false;
    } catch (error) {
      shutdownFailed = true;
      console.error("Service shutdown failed:", error);
    }
  }

  process.exitCode = shutdownFailed ? 1 : 0;
}

async function bootstrap(): Promise<void> {
  try {
    await registerServices();
    servicesInitialized = true;

    runtime = await startServer();

    console.info("BEAST 3.0 Executive Vice President service started.");
  } catch (error) {
    console.error("Application startup failed:", error);

    if (runtime) {
      try {
        await closeHttpServer();
      } catch (shutdownError) {
        console.error("HTTP cleanup after startup failure failed:", shutdownError);
      }
    }

    if (servicesInitialized) {
      try {
        await closeRegisteredServices();
        servicesInitialized = false;
      } catch (shutdownError) {
        console.error("Service cleanup after startup failure failed:", shutdownError);
      }
    }

    process.exitCode = 1;
  }
}

process.once("SIGINT", () => {
  void shutdown("SIGINT");
});

process.once("SIGTERM", () => {
  void shutdown("SIGTERM");
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
  void shutdown("unhandled promise rejection");
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  void shutdown("uncaught exception");
});

void bootstrap();
```
