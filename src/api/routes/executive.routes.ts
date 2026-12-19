
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export interface ExecutiveStatusSnapshot {
  executiveId: string;
  status: string;
  lastVerifiedAt: string | null;
  availability: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
}

export interface ContinuitySnapshot {
  mode: "NORMAL" | "LIMITED_CONTINUITY" | "MONITOR_ONLY";
  active: boolean;
  reason: string;
  checkedAt: string;
}

export interface ExecutiveRouteService {
  getExecutiveStatus(): Promise<ExecutiveStatusSnapshot>;
  getAvailability(): Promise<{
    availability: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
    lastHeartbeatAt: string | null;
    verificationExpiresAt: string | null;
  }>;
  getContinuityStatus(): Promise<ContinuitySnapshot>;
}

export interface ExecutiveRouteOptions {
  service: ExecutiveRouteService;
  authenticate: RequestHandler;
  authorizeRead: RequestHandler;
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

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string
): void {
  res.status(status).json({
    success: false,
    error: {
      code,
      message
    }
  });
}

export function createExecutiveRouter(
  options: ExecutiveRouteOptions
): Router {
  const router = Router();

  router.use(options.authenticate);
  router.use(options.authorizeRead);

  /**
   * GET /status
   * Returns the current executive status.
   */
  router.get(
    "/status",
    asyncHandler(async (_req, res) => {
      const status = await options.service.getExecutiveStatus();

      if (!status || !status.executiveId) {
        sendError(
          res,
          503,
          "EXECUTIVE_STATUS_UNAVAILABLE",
          "Executive status could not be verified."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: status
      });
    })
  );

  /**
   * GET /availability
   * Reports the latest verified availability state.
   * UNKNOWN must never be interpreted as UNAVAILABLE.
   */
  router.get(
    "/availability",
    asyncHandler(async (_req, res) => {
      const availability = await options.service.getAvailability();

      if (!availability) {
        sendError(
          res,
          503,
          "AVAILABILITY_UNAVAILABLE",
          "Executive availability could not be retrieved."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: availability
      });
    })
  );

  /**
   * GET /continuity
   * Reports the system's current continuity mode.
   * This endpoint does not activate or expand delegated authority.
   */
  router.get(
    "/continuity",
    asyncHandler(async (_req, res) => {
      const continuity = await options.service.getContinuityStatus();

      if (!continuity) {
        sendError(
          res,
          503,
          "CONTINUITY_STATUS_UNAVAILABLE",
          "Continuity status could not be verified."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: continuity
      });
    })
  );

  /**
   * GET /
   * Provides a read-only executive overview.
   */
  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const [status, availability, continuity] = await Promise.all([
        options.service.getExecutiveStatus(),
        options.service.getAvailability(),
        options.service.getContinuityStatus()
      ]);

      if (!status || !availability || !continuity) {
        sendError(
          res,
          503,
          "EXECUTIVE_OVERVIEW_INCOMPLETE",
          "The executive overview could not be fully verified."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: {
          status,
          availability,
          continuity
        }
      });
    })
  );

  return router;
}
