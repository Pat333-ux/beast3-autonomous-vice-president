```typescript
import type {
  Request,
  RequestHandler,
  Response,
} from "express";

import {
  DefectServiceError,
} from "../../validation/defect-service.js";

import type {
  DefectService,
} from "../../validation/defect-service.js";

import type {
  DefectRecord,
} from "../../validation/defect-types.js";

export interface DefectControllerOptions {
  service: DefectService;
}

function sendError(
  response: Response,
  statusCode: number,
  code: string,
  message: string,
): void {
  response.status(statusCode).json({
    status: "error",
    code,
    message,
  });
}

function getDefectId(request: Request): string | undefined {
  const defectId = request.params.defectId;

  if (
    typeof defectId !== "string" ||
    defectId.trim().length === 0 ||
    defectId.length > 150
  ) {
    return undefined;
  }

  return defectId;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function handleServiceError(
  response: Response,
  error: unknown,
): void {
  if (error instanceof DefectServiceError) {
    const statusCode =
      error.code === "NOT_FOUND" ? 404 :
      error.code === "CONFLICT" ? 409 :
      error.code === "VALIDATION_ERROR" ? 400 :
      500;

    sendError(
      response,
      statusCode,
      error.code,
      statusCode === 500
        ? "The defect operation could not be completed."
        : error.message,
    );

    return;
  }

  sendError(
    response,
    500,
    "INTERNAL_ERROR",
    "An unexpected defect-management error occurred.",
  );
}

export function createDefectController(
  options: DefectControllerOptions,
): {
  list: RequestHandler;
  getById: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
} {
  const list: RequestHandler = async (_request, response) => {
    try {
      const records = await options.service.listDefects();

      response.status(200).json({
        status: "success",
        data: records,
      });
    } catch (error) {
      handleServiceError(response, error);
    }
  };

  const getById: RequestHandler = async (request, response) => {
    const defectId = getDefectId(request);

    if (!defectId) {
      sendError(
        response,
        400,
        "INVALID_DEFECT_ID",
        "A valid defect identifier is required.",
      );
      return;
    }

    try {
      const record = await options.service.getDefect(defectId);

      response.status(200).json({
        status: "success",
        data: record,
      });
    } catch (error) {
      handleServiceError(response, error);
    }
  };

  const create: RequestHandler = async (request, response) => {
    if (!isRecord(request.body)) {
      sendError(
        response,
        400,
        "INVALID_REQUEST_BODY",
        "A valid defect record is required.",
      );
      return;
    }

    try {
      const record = request.body as unknown as DefectRecord;
      const created = await options.service.createDefect(record);

      response.status(201).json({
        status: "success",
        data: created,
      });
    } catch (error) {
      handleServiceError(response, error);
    }
  };

  const update: RequestHandler = async (request, response) => {
    const defectId = getDefectId(request);

    if (!defectId || !isRecord(request.body)) {
      sendError(
        response,
        400,
        "INVALID_UPDATE_REQUEST",
        "A valid defect identifier and update body are required.",
      );
      return;
    }

    try {
      const updated = await options.service.updateDefect(
        defectId,
        request.body,
      );

      response.status(200).json({
        status: "success",
        data: updated,
      });
    } catch (error) {
      handleServiceError(response, error);
    }
  };

  const remove: RequestHandler = async (request, response) => {
    const defectId = getDefectId(request);

    if (!defectId) {
      sendError(
        response,
        400,
        "INVALID_DEFECT_ID",
        "A valid defect identifier is required.",
      );
      return;
    }

    try {
      await options.service.deleteDefect(defectId);

      response.status(200).json({
        status: "success",
        message: "Defect record removed.",
      });
    } catch (error) {
      handleServiceError(response, error);
    }
  };

  return {
    list,
    getById,
    create,
    update,
    remove,
  };
}
```
