```typescript
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

import type {
  AuthenticatedPrincipal,
} from "./authorize.js";

export interface VerifiedIdentity {
  actorId: string;
  identityId: string;
  active: boolean;
}

export interface AuthenticationVerifier {
  verifyAccessToken(token: string): Promise<VerifiedIdentity | null>;
}

export interface AuthenticationMiddlewareOptions {
  verifier: AuthenticationVerifier;
}

function extractBearerToken(request: Request): string | undefined {
  const authorization = request.headers.authorization;

  if (!authorization) {
    return undefined;
  }

  const match = /^Bearer\s+([^\s]+)$/i.exec(authorization);

  if (!match || !match[1]) {
    return undefined;
  }

  return match[1];
}

function isValidIdentity(
  identity: VerifiedIdentity | null,
): identity is VerifiedIdentity {
  return (
    identity !== null &&
    identity.active === true &&
    typeof identity.actorId === "string" &&
    identity.actorId.trim().length > 0 &&
    typeof identity.identityId === "string" &&
    identity.identityId.trim().length > 0
  );
}

export function authenticate(
  options: AuthenticationMiddlewareOptions,
): RequestHandler {
  if (!options.verifier) {
    throw new Error("An authentication verifier is required.");
  }

  return async (
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    const token = extractBearerToken(request);

    if (!token) {
      response.status(401).json({
        status: "unauthorized",
        message: "A valid bearer access token is required.",
      });
      return;
    }

    try {
      const identity = await options.verifier.verifyAccessToken(token);

      if (!isValidIdentity(identity)) {
        response.status(401).json({
          status: "unauthorized",
          message: "The supplied identity could not be verified.",
        });
        return;
      }

      const principal: AuthenticatedPrincipal = {
        actorId: identity.actorId,
        identityId: identity.identityId,
        authenticated: true,
      };

      response.locals.authenticatedPrincipal = principal;

      next();
    } catch {
      response.status(503).json({
        status: "authentication_unavailable",
        message: "Identity verification is temporarily unavailable.",
      });
    }
  };
}
```
