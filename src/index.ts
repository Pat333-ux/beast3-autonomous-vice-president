```typescript
import { startServer, type ServerRuntime } from "./api/server.js";
import {
  closeRegisteredServices,
  registerServices,
  type RegisteredServices,
} from "./services/register-services.js";

const SHUTDOWN_TIMEOUT_MS = 15_000;

let runtime: ServerRuntime | undefined;
let services: RegisteredServices | undefined;
let shutdownPromise: Promise<void> | undefined;
let shuttingDown = false;

async function closeHttpServer(
  server: ServerRuntime["server"],
): Promise<void> {
  if (!server.listening) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      server.closeAllConnections();
      resolve();
    }, SHUTDOWN_TIMEOUT_MS);

    timeout.unref();

    server.close((error?: Error) => {
      clearTimeout(timeout);

      if (error) {
        reject(error);
        return;
      }

      resolve();
    });
  });
}

async function shutdown(reason: string): Promise<void> {
  if (shutdownPromise) {
    return shutdownPromise;
  }

  shuttingDown = true;

  shutdownPromise = (async () => {
    console.info(`Shutdown requested: ${reason}`);

    let shutdownFailed = false;

    if (runtime) {
      try {
        await closeHttpServer(runtime.server);
        runtime = undefined;
        console.info("HTTP server stopped.");
      } catch (error) {
        shutdownFailed = true;
        console.error("HTTP server shutdown failed:", error);
      }
    }

    if (services) {
      try {
        await closeRegisteredServices();
        services = undefined;
        console.info("Application services stopped.");
      } catch (error) {
        shutdownFailed = true;
        console.error("Application service shutdown failed:", error);
      }
    }

    if (shutdownFailed) {
      process.exitCode = 1;
    }
  })();

  return shutdownPromise;
}

async function startApplication(): Promise<void> {
  try {
    console.info("Initializing BEAST 3.0 executive services...");

    services = await registerServices();

    console.info("Executive services initialized.");
    console.info("Starting HTTP server with registered services...");

    runtime = await startServer(services);

    console.info("BEAST 3.0 Autonomous Vice President started.");
  } catch (error) {
    console.error("Application startup failed:", error);

    process.exitCode = 1;
    await shutdown("startup failure");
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
  process.exitCode = 1;
  void shutdown("unhandled promise rejection");
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception:", error);
  process.exitCode = 1;
  void shutdown("uncaught exception");
});

if (!shuttingDown) {
  void startApplication();
}
```
