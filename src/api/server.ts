```typescript
import { createServer, type Server } from "node:http";
import express, { type Express } from "express";
import helmet from "helmet";
import pinoHttp from "pino-http";

import type { RegisteredServices } from "../services/register-services.js";
import { apiErrorHandler } from "./middleware/error-handler.js";
import { requestContext } from "./middleware/request-context.js";

export interface ServerConfiguration {
  port: number;
  host: string;
  environment: string;
  corsOrigins: string[];
}

export interface ServerRuntime {
  app: Express;
  server: Server;
  configuration: ServerConfiguration;
}

function loadServerConfiguration(): ServerConfiguration {
  const rawPort = process.env.PORT ?? "3000";
  const port = Number(rawPort);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const host = process.env.HOST?.trim() || "0.0.0.0";
  const environment = process.env.NODE_ENV?.trim() || "development";

  const corsOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (environment === "production" && corsOrigins.length === 0) {
    throw new Error(
      "CORS_ORIGINS must be explicitly configured in production.",
    );
  }

  return {
    port,
    host,
    environment,
    corsOrigins,
  };
}

function applyCorsPolicy(
  app: Express,
  allowedOrigins: string[],
): void {
  const allowedOriginSet = new Set(allowedOrigins);

  app.use((request, response, next) => {
    const origin = request.headers.origin;

    if (origin && allowedOriginSet.has(origin)) {
      response.setHeader("Access-Control-Allow-Origin", origin);
      response.setHeader("Vary", "Origin");
      response.setHeader(
        "Access-Control-Allow-Methods",
        "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      );
      response.setHeader(
        "Access-Control-Allow-Headers",
        "Content-Type, Authorization, X-Request-ID",
      );
    }

    if (request.method === "OPTIONS") {
      if (origin && !allowedOriginSet.has(origin)) {
        response.status(403).json({
          status: "forbidden",
          message: "Origin is not permitted.",
        });
        return;
      }

      response.status(204).end();
      return;
    }

    next();
  });
}

export function createApp(
  services?: RegisteredServices,
  configuration: ServerConfiguration = loadServerConfiguration(),
): Express {
  const app = express();

  app.disable("x-powered-by");

  app.use(helmet());
  applyCorsPolicy(app, configuration.corsOrigins);

  app.use(requestContext);
  app.use(express.json({ limit: "1mb" }));
  app.use(express.urlencoded({ extended: false, limit: "1mb" }));
  app.use(pinoHttp());

  app.get("/health", (_request, response) => {
    response.status(200).json({
      status: "healthy",
      service: "beast3-autonomous-vice-president",
      environment: configuration.environment,
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/ready", async (_request, response) => {
    if (!services) {
      response.status(503).json({
        status: "not_ready",
        reason: "Required application services are not registered.",
      });
      return;
    }

    try {
      await services.database.healthCheck();

      response.status(200).json({
        status: "ready",
        checks: {
          database: "available",
          executiveServices: "registered",
        },
        timestamp: new Date().toISOString(),
      });
    } catch {
      response.status(503).json({
        status: "not_ready",
        checks: {
          database: "unavailable",
        },
        timestamp: new Date().toISOString(),
      });
    }
  });

  app.use((_request, response) => {
    response.status(404).json({
      status: "not_found",
      message: "The requested API route does not exist.",
    });
  });

  app.use(apiErrorHandler);

  return app;
}

export async function startServer(
  services?: RegisteredServices,
): Promise<ServerRuntime> {
  const configuration = loadServerConfiguration();
  const app = createApp(services, configuration);
  const server = createServer(app);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      server.off("listening", onListening);
      reject(error);
    };

    const onListening = (): void => {
      server.off("error", onError);
      resolve();
    };

    server.once("error", onError);
    server.once("listening", onListening);

    server.listen(configuration.port, configuration.host);
  });

  console.info(
    `BEAST 3.0 API listening on ${configuration.host}:${configuration.port}`,
  );

  return {
    app,
    server,
    configuration,
  };
}
```
