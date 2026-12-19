```typescript
import type {
  RequestHandler,
  Router,
} from "express";

import {
  protectRoute,
  type ProtectedRouteOptions,
} from "../middleware/protect-route.js";

export interface ProtectedEndpointOptions {
  path: string;
  security: ProtectedRouteOptions;
  handler: RequestHandler;
}

function validateEndpointPath(path: string): void {
  if (
    !path.startsWith("/") ||
    path.includes("?") ||
    path.includes("#")
  ) {
    throw new Error(
      "Protected endpoint paths must be valid absolute route paths.",
    );
  }
}

function buildMiddleware(
  options: ProtectedEndpointOptions,
): RequestHandler[] {
  validateEndpointPath(options.path);

  if (typeof options.handler !== "function") {
    throw new Error("A valid endpoint handler is required.");
  }

  return [
    ...protectRoute(options.security),
    options.handler,
  ];
}

export function mountProtectedGet(
  router: Router,
  options: ProtectedEndpointOptions,
): void {
  router.get(options.path, ...buildMiddleware(options));
}

export function mountProtectedPost(
  router: Router,
  options: ProtectedEndpointOptions,
): void {
  router.post(options.path, ...buildMiddleware(options));
}

export function mountProtectedPatch(
  router: Router,
  options: ProtectedEndpointOptions,
): void {
  router.patch(options.path, ...buildMiddleware(options));
}

export function mountProtectedDelete(
  router: Router,
  options: ProtectedEndpointOptions,
): void {
  router.delete(options.path, ...buildMiddleware(options));
}
```
