```typescript
import express, {
  type Express,
  type Request,
  type Response,
  type NextFunction,
} from "express";

import helmet from "helmet";
import cors from "cors";
import pinoHttp from "pino-http";

import { logger } from "../operations/logger.js";

export interface ServerConfiguration {
  host: string;
  port: number;
  environment: string;
  corsOrigins: string[];
}

export interface ServerRuntime {
  app: Express;
  server: import("node:http").Server;
  host: string;
  port: number;
}

function loadConfiguration(): ServerConfiguration {
  const port = Number(process.env.PORT ?? 3000);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }

  const corsOrigins = (process.env.CORS_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

  return {
    host: process.env.HOST ?? "0.0.0.0",
    port,
    environment: process.env.NODE_ENV ?? "development",
    corsOrigins,
  };
}

export function createApp(): Express {
  const configuration = loadConfiguration();
  const app = express();

  app.disable("x-powered-by");

  app.use(helmet());

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) {
          callback(null, true);
          return;
        }

        if (
          configuration.corsOrigins.length === 0 &&
          configuration.environment !== "production"
        ) {
          callback(null, true);
          return;
        }

        if (configuration.corsOrigins.includes(origin)) {
          callback(null, true);
          return;
        }

        callback(new Error("Origin is not allowed by CORS."));
      },
      credentials: true,
    }),
  );

  app.use(
    express.json({
      limit: "1mb",
      strict: true,
    }),
  );

  app.use(express.urlencoded({ extended: false, limit: "1mb" }));

  app.use(
    pinoHttp({
      logger,
      redact: [
        "req.headers.authorization",
        "req.headers.cookie",
        "req.body.password",
        "req.body.token",
      ],
    }),
  );

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "beast3-autonomous-vice-president",
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/ready", (_req: Request, res: Response) => {
    res.status(503).json({
      status: "not_ready",
      message: "Application services have not completed readiness checks.",
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    (
      error: unknown,
      _req: Request,
      res: Response,
      _next: NextFunction,
    ) => {
      logger.error(
        {
          error:
            error instanceof Error
              ? error.message
              : "Unknown request error",
        },
        "HTTP request failed",
      );

      if (res.headersSent) {
        return;
      }

      res.status(500).json({
        error: "INTERNAL_SERVER_ERROR",
        message: "The request could not be completed.",
      });
    },
  );

  return app;
}

export async function startServer(): Promise<ServerRuntime> {
  const configuration = loadConfiguration();
  const app = createApp();

  const server = await new Promise<import("node:http").Server>(
    (resolve, reject) => {
      const instance = app.listen(
        configuration.port,
        configuration.host,
        () => resolve(instance),
      );

      instance.once("error", reject);
    },
  );

  logger.info(
    {
      host: configuration.host,
      port: configuration.port,
      environment: configuration.environment,
    },
    "BEAST 3.0 Autonomous Vice President API started",
  );

  return {
    app,
    server,
    host: configuration.host,
    port: configuration.port,
  };
}
```
