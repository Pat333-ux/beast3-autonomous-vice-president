
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export interface GovernancePolicyRecord {
  id: string;
  name: string;
  version: string;
  status: "ACTIVE" | "DRAFT" | "RETIRED";
  effectiveAt: string;
  description: string;
}

export interface DelegationRecord {
  id: string;
  delegatorId: string;
  delegateId: string;
  scope: string[];
  status: "ACTIVE" | "SUSPENDED" | "REVOKED" | "EXPIRED";
  effectiveAt: string;
  expiresAt: string;
}

export interface SuccessionStatus {
  currentMode: "NORMAL" | "LIMITED_CONTINUITY" | "MONITOR_ONLY";
  primaryExecutiveStatus: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN";
  delegatedAuthorityVerified: boolean;
  lastEvaluatedAt: string;
}

export interface GovernanceRouteService {
  listPolicies(
    limit: number,
    offset: number
  ): Promise<GovernancePolicyRecord[]>;

  getPolicy(policyId: string): Promise<GovernancePolicyRecord | null>;

  listDelegations(
    limit: number,
    offset: number
  ): Promise<DelegationRecord[]>;

  getDelegation(
    delegationId: string
  ): Promise<DelegationRecord | null>;

  getSuccessionStatus(): Promise<SuccessionStatus>;
}

export interface GovernanceRouteOptions {
  service: GovernanceRouteService;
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

function validatePagination(
  req: Request,
  res: Response
): { limit: number; offset: number } | null {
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
    return null;
  }

  return { limit, offset };
}

export function createGovernanceRouter(
  options: GovernanceRouteOptions
): Router {
  const router = Router();

  router.use(options.authenticate);
  router.use(options.authorizeRead);

  /**
   * GET /policies
   * Lists governance policies.
   */
  router.get(
    "/policies",
    asyncHandler(async (req, res) => {
      const pagination = validatePagination(req, res);
      if (!pagination) return;

      const policies = await options.service.listPolicies(
        pagination.limit,
        pagination.offset
      );

      res.status(200).json({
        success: true,
        data: policies,
        pagination
      });
    })
  );

  /**
   * GET /policies/:policyId
   * Retrieves one governance policy.
   */
  router.get(
    "/policies/:policyId",
    asyncHandler(async (req, res) => {
      const policyId = req.params.policyId;

      if (!policyId || policyId.length > 128) {
        sendError(
          res,
          400,
          "INVALID_POLICY_ID",
          "A valid policy identifier is required."
        );
        return;
      }

      const policy = await options.service.getPolicy(policyId);

      if (!policy) {
        sendError(
          res,
          404,
          "POLICY_NOT_FOUND",
          "The requested governance policy was not found."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: policy
      });
    })
  );

  /**
   * GET /delegations
   * Lists recorded authority delegations.
   */
  router.get(
    "/delegations",
    asyncHandler(async (req, res) => {
      const pagination = validatePagination(req, res);
      if (!pagination) return;

      const delegations = await options.service.listDelegations(
        pagination.limit,
        pagination.offset
      );

      res.status(200).json({
        success: true,
        data: delegations,
        pagination
      });
    })
  );

  /**
   * GET /delegations/:delegationId
   * Retrieves a specific delegation record.
   */
  router.get(
    "/delegations/:delegationId",
    asyncHandler(async (req, res) => {
      const delegationId = req.params.delegationId;

      if (!delegationId || delegationId.length > 128) {
        sendError(
          res,
          400,
          "INVALID_DELEGATION_ID",
          "A valid delegation identifier is required."
        );
        return;
      }

      const delegation = await options.service.getDelegation(
        delegationId
      );

      if (!delegation) {
        sendError(
          res,
          404,
          "DELEGATION_NOT_FOUND",
          "The requested delegation record was not found."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: delegation
      });
    })
  );

  /**
   * GET /succession
   * Reports succession and continuity state.
   */
  router.get(
    "/succession",
    asyncHandler(async (_req, res) => {
      const succession = await options.service.getSuccessionStatus();

      if (!succession) {
        sendError(
          res,
          503,
          "SUCCESSION_STATUS_UNAVAILABLE",
          "Succession status could not be verified."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: succession,
        notice:
          "This is a software governance status report, not a legal appointment or determination of incapacity."
      });
    })
  );

  return router;
}
