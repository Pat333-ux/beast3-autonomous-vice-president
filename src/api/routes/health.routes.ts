
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export type ComponentHealth =
  | "HEALTHY"
  | "DEGRADED"
  | "UNAVAILABLE"
  | "UNKNOWN";

export interface HealthComponent {
  name: string;
  status: ComponentHealth;
  checkedAt: string;
  responseTimeMs?: number;
  message?: string;
}

export interface HealthSnapshot {
  status: "HEALTHY" | "DEGRADED" | "UNAVAILABLE";
  components: HealthComponent[];
  generatedAt: string;
}

export interface HealthRouteService {
  checkHealth(): Promise<HealthSnapshot>;
  checkReadiness(): Promise<{
    ready: boolean;
    blockers: string[];
    checkedAt: string;
  }>;
}

export interface HealthRouteOptions {
  service: HealthRouteService;
  authenticate?: RequestHandler;
  authorizeRead?: RequestHandler;
  includeDetailedHealth?: boolean;
}

function asyncHandler(
  handler: (
    req: Request,
    res: Response,
    next: NextFunction
  ) => Promise<void>
): RequestHandler {
  return (req, res, next) => {
    void handler(req, res, next).catch(next);
  };
}

export function createHealthRouter(
  options: HealthRouteOptions
): Router {
  const router = Router();

  /**
   * GET /live
   * Indicates whether the API process is responding.
   *
   * This endpoint intentionally does not expose internal details.
   */
  router.get("/live", (_req, res) => {
    res.status(200).json({
      success: true,
      status: "LIVE",
      timestamp: new Date().toISOString()
    });
  });

  /**
   * GET /ready
   * Indicates whether the application can accept traffic.
   */
  router.get(
    "/ready",
    asyncHandler(async (_req, res) => {
      const readiness = await options.service.checkReadiness();

      if (!readiness || typeof readiness.ready !== "boolean") {
        res.status(503).json({
          success: false,
          status: "NOT_READY",
          error: "Readiness could not be verified."
        });
        return;
      }

      res.status(readiness.ready ? 200 : 503).json({
        success: readiness.ready,
        status: readiness.ready ? "READY" : "NOT_READY",
        blockers: readiness.blockers,
        checkedAt: readiness.checkedAt
      });
    })
  );

  /**
   * GET /details
   * Provides component-level health information.
   * Requires authentication and read authorization.
   */
  router.get(
    "/details",
    options.authenticate ?? ((_req, res, next) => next()),
    options.authorizeRead ?? ((_req, res, next) => next()),
    asyncHandler(async (_req, res) => {
      if (options.includeDetailedHealth !== true) {
        res.status(404).json({
          success: false,
          error: "Detailed health reporting is disabled."
        });
        return;
      }

      const health = await options.service.checkHealth();

      if (!health) {
        res.status(503).json({
          success: false,
          status: "UNAVAILABLE",
          error: "Detailed health information is unavailable."
        });
        return;
      }

      const statusCode =
        health.status === "HEALTHY"
          ? 200
          : health.status === "DEGRADED"
            ? 200
            : 503;

      res.status(statusCode).json({
        success: statusCode === 200,
        data: health
      });
    })
  );

  return router;
}
