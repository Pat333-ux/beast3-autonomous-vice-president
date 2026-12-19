
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export interface ApprovalRecord {
  id: string;
  requestId: string;
  requesterId: string;
  action: string;
  riskLevel: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  status: "PENDING" | "APPROVED" | "REJECTED" | "EXPIRED";
  createdAt: string;
  expiresAt: string | null;
}

export interface ApprovalQueueSnapshot {
  total: number;
  pending: number;
  approved: number;
  rejected: number;
  expired: number;
  generatedAt: string;
}

export interface ApprovalRouteService {
  listApprovals(
    limit: number,
    offset: number,
    status?: string
  ): Promise<ApprovalRecord[]>;

  getApproval(approvalId: string): Promise<ApprovalRecord | null>;

  getQueueSnapshot(): Promise<ApprovalQueueSnapshot>;
}

export interface ApprovalRouteOptions {
  service: ApprovalRouteService;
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

function parseInteger(
  value: unknown,
  fallback: number
): number | null {
  if (value === undefined) return fallback;

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 0) {
    return null;
  }

  return parsed;
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string
): void {
  res.status(status).json({
    success: false,
    error: { code, message }
  });
}

const ALLOWED_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "EXPIRED"
] as const;

export function createApprovalsRouter(
  options: ApprovalRouteOptions
): Router {
  const router = Router();

  router.use(options.authenticate);
  router.use(options.authorizeRead);

  /**
   * GET /
   * Returns approval queue metrics.
   */
  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const snapshot = await options.service.getQueueSnapshot();

      if (!snapshot) {
        sendError(
          res,
          503,
          "APPROVAL_QUEUE_UNAVAILABLE",
          "Approval queue metrics could not be retrieved."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: snapshot
      });
    })
  );

  /**
   * GET /queue
   * Returns a paginated approval queue.
   */
  router.get(
    "/queue",
    asyncHandler(async (req, res) => {
      const limit = parseInteger(req.query.limit, 25);
      const offset = parseInteger(req.query.offset, 0);

      if (
        limit === null ||
        offset === null ||
        limit < 1 ||
        limit > 100
      ) {
        sendError(
          res,
          400,
          "INVALID_PAGINATION",
          "Limit must be between 1 and 100 and offset must be non-negative."
        );
        return;
      }

      const status = req.query.status;

      if (
        status !== undefined &&
        (typeof status !== "string" ||
          !ALLOWED_STATUSES.includes(
            status as typeof ALLOWED_STATUSES[number]
          ))
      ) {
        sendError(
          res,
          400,
          "INVALID_APPROVAL_STATUS",
          "The requested approval status is not supported."
        );
        return;
      }

      const approvals = await options.service.listApprovals(
        limit,
        offset,
        status as string | undefined
      );

      res.status(200).json({
        success: true,
        data: approvals,
        pagination: { limit, offset, status: status ?? null }
      });
    })
  );

  /**
   * GET /:approvalId
   * Retrieves one approval record.
   */
  router.get(
    "/:approvalId",
    asyncHandler(async (req, res) => {
      const approvalId = req.params.approvalId;

      if (!approvalId || approvalId.length > 128) {
        sendError(
          res,
          400,
          "INVALID_APPROVAL_ID",
          "A valid approval identifier is required."
        );
        return;
      }

      const approval = await options.service.getApproval(approvalId);

      if (!approval) {
        sendError(
          res,
          404,
          "APPROVAL_NOT_FOUND",
          "The requested approval record was not found."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: approval
      });
    })
  );

  return router;
}
