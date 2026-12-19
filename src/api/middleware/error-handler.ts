```typescript
import type {
  ErrorRequestHandler,
  Request,
  Response,
} from "express";

export interface ApiError extends Error {
  statusCode?: number;
  code?: string;
  expose?: boolean;
}

function getRequestId(request: Request): string | undefined {
  return request.requestContext?.requestId;
}

function isValidStatusCode(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 400 &&
    value <= 599
  );
}

export const apiErrorHandler: ErrorRequestHandler = (
  error: unknown,
  request: Request,
  response: Response,
  _next,
): void => {
  if (response.headersSent) {
    return;
  }

  const apiError =
    error instanceof Error ? (error as ApiError) : undefined;

  const statusCode = isValidStatusCode(apiError?.statusCode)
    ? apiError.statusCode
    : 500;

  const requestId = getRequestId(request);

  const safeCode =
    typeof apiError?.code === "string" &&
    /^[A-Z0-9_]{1,64}$/.test(apiError.code)
      ? apiError.code
      : "INTERNAL_ERROR";

  const message =
    statusCode < 500 && apiError?.expose === true
      ? apiError.message
      : statusCode === 500
        ? "An unexpected server error occurred."
        : "The request could not be completed.";

  console.error(
    JSON.stringify({
      event: "api.request.failed",
      requestId,
      method: request.method,
      path: request.path,
      statusCode,
      errorCode: safeCode,
      occurredAt: new Date().toISOString(),
    }),
  );

  response.status(statusCode).json({
    status: "error",
    code: safeCode,
    message,
    ...(requestId ? { requestId } : {}),
  });
};
```
