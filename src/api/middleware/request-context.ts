```typescript
import { randomUUID } from "node:crypto";

import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

declare global {
  namespace Express {
    interface Request {
      requestContext?: {
        requestId: string;
        startedAt: string;
      };
    }
  }
}

function getTrustedRequestId(request: Request): string | undefined {
  const supplied = request.headers["x-request-id"];

  if (
    typeof supplied === "string" &&
    REQUEST_ID_PATTERN.test(supplied)
  ) {
    return supplied;
  }

  return undefined;
}

export const requestContext: RequestHandler = (
  request: Request,
  response: Response,
  next: NextFunction,
): void => {
  const requestId = getTrustedRequestId(request) ?? randomUUID();
  const startedAt = new Date().toISOString();

  request.requestContext = {
    requestId,
    startedAt,
  };

  response.setHeader("X-Request-ID", requestId);

  response.on("finish", () => {
    const elapsedMilliseconds = Date.now() -
      new Date(startedAt).getTime();

    console.info(
      JSON.stringify({
        event: "api.request.completed",
        requestId,
        method: request.method,
        path: request.path,
        statusCode: response.statusCode,
        elapsedMilliseconds,
        occurredAt: new Date().toISOString(),
      }),
    );
  });

  next();
};
```
