
import {
  Router,
  Request,
  Response,
  NextFunction,
  RequestHandler
} from "express";

export interface OperationTask {
  id: string;
  name: string;
  status: string;
  priority: string;
  createdAt: string;
  updatedAt: string;
}

export interface OperationIncident {
  id: string;
  title: string;
  severity: string;
  status: string;
  createdAt: string;
}

export interface OperationsSnapshot {
  totalTasks: number;
  pendingTasks: number;
  activeTasks: number;
  completedTasks: number;
  openIncidents: number;
  generatedAt: string;
}

export interface OperationsRouteService {
  listTasks(limit: number, offset: number): Promise<OperationTask[]>;
  getTask(taskId: string): Promise<OperationTask | null>;
  listIncidents(limit: number, offset: number): Promise<OperationIncident[]>;
  getIncident(incidentId: string): Promise<OperationIncident | null>;
  getSnapshot(): Promise<OperationsSnapshot>;
}

export interface OperationsRouteOptions {
  service: OperationsRouteService;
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

function parsePagination(value: unknown, fallback: number): number | null {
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

export function createOperationsRouter(
  options: OperationsRouteOptions
): Router {
  const router = Router();

  router.use(options.authenticate);
  router.use(options.authorizeRead);

  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      const snapshot = await options.service.getSnapshot();

      if (!snapshot) {
        sendError(
          res,
          503,
          "OPERATIONS_STATUS_UNAVAILABLE",
          "Operational status could not be retrieved."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: snapshot
      });
    })
  );

  router.get(
    "/tasks",
    asyncHandler(async (req, res) => {
      const limit = parsePagination(req.query.limit, 25);
      const offset = parsePagination(req.query.offset, 0);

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

      const tasks = await options.service.listTasks(limit, offset);

      res.status(200).json({
        success: true,
        data: tasks,
        pagination: { limit, offset }
      });
    })
  );

  router.get(
    "/tasks/:taskId",
    asyncHandler(async (req, res) => {
      const taskId = req.params.taskId;

      if (!taskId || taskId.length > 128) {
        sendError(
          res,
          400,
          "INVALID_TASK_ID",
          "A valid task identifier is required."
        );
        return;
      }

      const task = await options.service.getTask(taskId);

      if (!task) {
        sendError(res, 404, "TASK_NOT_FOUND", "Task was not found.");
        return;
      }

      res.status(200).json({
        success: true,
        data: task
      });
    })
  );

  router.get(
    "/incidents",
    asyncHandler(async (req, res) => {
      const limit = parsePagination(req.query.limit, 25);
      const offset = parsePagination(req.query.offset, 0);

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

      const incidents = await options.service.listIncidents(limit, offset);

      res.status(200).json({
        success: true,
        data: incidents,
        pagination: { limit, offset }
      });
    })
  );

  router.get(
    "/incidents/:incidentId",
    asyncHandler(async (req, res) => {
      const incidentId = req.params.incidentId;

      if (!incidentId || incidentId.length > 128) {
        sendError(
          res,
          400,
          "INVALID_INCIDENT_ID",
          "A valid incident identifier is required."
        );
        return;
      }

      const incident = await options.service.getIncident(incidentId);

      if (!incident) {
        sendError(
          res,
          404,
          "INCIDENT_NOT_FOUND",
          "Incident was not found."
        );
        return;
      }

      res.status(200).json({
        success: true,
        data: incident
      });
    })
  );

  return router;
}
