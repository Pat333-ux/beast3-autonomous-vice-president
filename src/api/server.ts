
import express, {
  Express,
  NextFunction,
  Request,
  Response,
} from "express";
import helmet from "helmet";
import cors from "cors";

import executiveRoutes from "./routes/executive.routes";
import operationsRoutes from "./routes/operations.routes";
import approvalsRoutes from "./routes/approvals.routes";
import governanceRoutes from "./routes/governance.routes";
import githubRoutes from "./routes/github.routes";
import auditRoutes from "./routes/audit.routes";
import healthRoutes from "./routes/health.routes";

export interface ServerConfiguration {
  host: string;
  port: number;
  environment: "development" | "test" | "production";
  allowedOrigins: string[];
  trustProxy: boolean;
  requestTimeoutMs: number;
  shutdownTimeoutMs: number;
}

export interface ServerRuntime {
  app: Express;
  server: ReturnType<Express["listen"]>;
  shutdown: () => Promise<void>;
}

function readConfiguration(): ServerConfiguration {
  const port = Number(process.env.PORT ?? 3000);

  if (
    !Number.isSafeInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("PORT must be a valid TCP port.");
  }

  const environment =
    process.env.NODE_ENV ?? "development";

  if (
    !["development", "test", "production"].includes(environment)
  ) {
    throw new Error("Invalid NODE_ENV.");
  }

  const allowedOrigins = (
    process.env.ALLOWED_ORIGINS ?? ""
  )
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (environment === "production" && allowedOrigins.length === 0) {
    throw new Error(
      "Production requires an explicit ALLOWED_ORIGINS configuration."
    );
  }

  return {
    host: process.env.HOST ?? "127.0.0.1",
    port,
    environment: environment as ServerConfiguration["environment"],
    allowedOrigins,
    trustProxy: process.env.TRUST_PROXY === "true",
    requestTimeoutMs: 30_000,
    shutdownTimeoutMs: 15_000,
  };
}

function createApplication(
  configuration: ServerConfiguration
): Express {
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", configuration.trustProxy ? 1 : false);

  app.use(
    helmet({
      contentSecurityPolicy:
        configuration.environment === "production"
          ? undefined
          : false,
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Non-browser clients may omit Origin. Authentication
        // and authorization remain mandatory for protected routes.
        if (!origin) {
          callback(null, true);
          return;
        }

        if (configuration.allowedOrigins.includes(origin)) {
          callback(null, true);
          return;
        }

        callback(new Error("Origin is not permitted."));
      },
      credentials: false,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: [
        "Content-Type",
        "Authorization",
        "X-Request-ID",
      ],
    })
  );

  app.use(
    express.json({
      limit: "1mb",
      strict: true,
      type: "application/json",
    })
  );

  app.use((request, response, next) => {
    response.setTimeout(configuration.requestTimeoutMs, () => {
      if (!response.headersSent) {
        response.status(408).json({
          error: "REQUEST_TIMEOUT",
          message: "The request exceeded the allowed processing time.",
        });
      }
    });

    next();
  });

  app.get("/", (_request, response) => {
    response.status(200).json({
      service: "BEAST 3.0 Autonomous Vice President API",
      status: "available",
      environment: configuration.environment,
    });
  });

  app.use("/api/v1/health", healthRoutes);
  app.use("/api/v1/executive", executiveRoutes);
  app.use("/api/v1/operations", operationsRoutes);
  app.use("/api/v1/approvals", approvalsRoutes);
  app.use("/api/v1/governance", governanceRoutes);
  app.use("/api/v1/github", githubRoutes);
  app.use("/api/v1/audit", auditRoutes);

  app.use((_request, response) => {
    response.status(404).json({
      error: "NOT_FOUND",
      message: "The requested API endpoint does not exist.",
    });
  });

  app.use(
    (
      error: Error & { status?: number },
      _request: Request,
      response: Response,
      _next: NextFunction
    ) => {
      const status =
        error.status && error.status >= 400 && error.status < 500
          ? error.status
          : 500;

      // Do not expose stack traces, tokens, or internal error details.
      response.status(status).json({
        error:
          status === 500
            ? "INTERNAL_SERVER_ERROR"
            : "REQUEST_ERROR",
        message:
          status === 500
            ? "The server could not complete the request."
            : error.message,
      });
    }
  );

  return app;
}

export async function startServer(
  suppliedConfiguration?: ServerConfiguration
): Promise<ServerRuntime> {
  const configuration =
    suppliedConfiguration ?? readConfiguration();

  const app = createApplication(configuration);

  const server = await new Promise<
    ReturnType<Express["listen"]>
  >((resolve, reject) => {
    const instance = app.listen(
      configuration.port,
      configuration.host,
      () => resolve(instance)
    );

    instance.once("error", reject);
  });

  let shuttingDown = false;

  const shutdown = async (): Promise<void> => {
    if (shuttingDown) {
      return;
    }

    shuttingDown = true;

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
      }, configuration.shutdownTimeoutMs);

      timeout.unref();
    });
  };

  return {
    app,
    server,
    shutdown,
  };
}

if (require.main === module) {
  startServer()
    .then((runtime) => {
      process.stdout.write(
        `BEAST 3.0 API listening on configured host and port.\n`
      );

      const stop = async (signal: string): Promise<void> => {
        process.stdout.write(`Received ${signal}; shutting down.\n`);

        try {
          await runtime.shutdown();
          process.exitCode = 0;
        } catch {
          process.exitCode = 1;
        }
      };

      process.once("SIGTERM", () => void stop("SIGTERM"));
      process.once("SIGINT", () => void stop("SIGINT"));
    })
    .catch(() => {
      process.stderr.write("BEAST 3.0 API startup failed.\n");
      process.exitCode = 1;
    });
}
