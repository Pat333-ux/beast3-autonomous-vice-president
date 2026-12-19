```typescript
import type { RequestHandler } from "express";

import {
  authenticate,
  type AuthenticationMiddlewareOptions,
} from "./authenticate.js";

import {
  authorize,
  type AuthorizationMiddlewareOptions,
} from "./authorize.js";

export interface ProtectedRouteOptions {
  authentication: AuthenticationMiddlewareOptions;
  authorization: AuthorizationMiddlewareOptions;
}

/**
 * Creates the ordered middleware chain for a protected API route.
 *
 * Authentication must succeed before authorization is evaluated.
 * Authorization must succeed and its audit event must be recorded
 * before the route handler is allowed to execute.
 */
export function protectRoute(
  options: ProtectedRouteOptions,
): RequestHandler[] {
  if (
    options.authorization.authorizationService === undefined ||
    options.authorization.auditWriter === undefined
  ) {
    throw new Error(
      "Protected routes require authorization and audit services.",
    );
  }

  return [
    authenticate(options.authentication),
    authorize(options.authorization),
  ];
}
```
