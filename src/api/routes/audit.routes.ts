
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export interface AuditRecord {
  id: string;
  eventType: string;
  actorId: string;
  resourceType: string;
  resourceId: string;
  outcome: string;
  timestamp: string;
  previousHash: string | null;
  recordHash: string;
}

export interface AuditIntegrityReport {
  verified: boolean;
  checkedRecords: number;
  failedRecords: number;
  lastVerifiedAt: string;
  findings: Array<{
    recordId: string;
    reason: string;
  }>;
}

export interface AuditRouteService {
  listRecords(
    limit: number,
    offset: number,
    eventType?: string
  ): Promise<AuditRecord[]>;

  getRecord(recordId: string): Promise<AuditRecord | null>;

  verifyIntegrity(): Promise<AuditIntegrityReport>;
}

export interface AuditRouteOptions {
  service: AuditRouteService;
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
    error: { code, message }
  });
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

export function createAuditRouter(
  options: AuditRouteOptions
): Router {
  const router = Router();

  router.use(options.authenticate);
  router.use(options.authorizeRead);

  /**
   * GET /records
   * Lists audit records with optional event filtering.
   */
  router.get(
    "/records",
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

      const eventType = req.query.eventType;

      if (
        eventType !== undefined &&
        (typeof eventType !== "string" ||
          eventType.length < 1 ||
          eventType.length > 100)
      ) {
        sendError(
          res,
          400,
          "INVALID_EVENT_TYPE",
          "The event type filter is invalid."
        );
        return;
      }

      const records = await options.service.listRecords(
        limit,
        offset,
        eventType as string | undefined
      );

      res.status(200).json({
        success: true,
        data: records,
        pagination: {
          limit,
          offset,
          eventType: eventType ?? null
        }
      });
    })
  );

  /**
   * GET /records/:recordId
   * Retrieves one audit record.
   */
  router.get(
    "/records/:recordId",
    asyncHandler(async (req, res) => {
      const recordId = req.params.recordId;

      if (!recordId || recordId.length > 128) {
        sendError(
          res,
          400,
          "INVALID_AUDIT_RECORD_ID",
          "A valid audit record identifier is required."
        );
        return;
      }

      const record = await options.service.getRecord(recordId);

      if (!record) {
        sendError(
          res,
          404,
          "AUDIT_RECORD_NOT_FOUND",
          "The requested audit record was not found."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: record
      });
    })
  );

  /**
   * GET /integrity
   * Runs and returns an audit integrity verification report.
   */
  router.get(
    "/integrity",
    asyncHandler(async (_req, res) => {
      const report = await options.service.verifyIntegrity();

      if (!report) {
        sendError(
          res,
          503,
          "AUDIT_VERIFICATION_UNAVAILABLE",
          "Audit integrity could not be verified."
        );
        return;
      }

      res.status(report.verified ? 200 : 409).json({
        success: report.verified,
        data: report,
        notice:
          "A successful hash-chain check verifies record consistency, not the truth of every recorded event or the legal authority of its actor."
      });
    })
  );

  return router;
}
