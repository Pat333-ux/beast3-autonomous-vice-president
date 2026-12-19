```typescript
import type {
  NextFunction,
  Request,
  RequestHandler,
  Response,
} from "express";

export interface AuthenticatedPrincipal {
  actorId: string;
  identityId: string;
  authenticated: true;
}

export interface AuthorizationRequest {
  actorId: string;
  identityId: string;
  permission: string;
  resource: string;
}

export interface AuthorizationResult {
  allowed: boolean;
  reasonCode: string;
  delegationId?: string;
}

export interface AuthorizationService {
  authorize(
    request: AuthorizationRequest,
  ): Promise<AuthorizationResult>;
}

export interface AuthorizationAuditEvent {
  eventType: "authorization.allowed" | "authorization.denied";
  actorId: string;
  identityId: string;
  permission: string;
  resource: string;
  decision: "allowed" | "denied";
  reasonCode: string;
  delegationId?: string;
  occurredAt: string;
  requestId?: string;
}

export interface AuthorizationAuditWriter {
  record(event: AuthorizationAuditEvent): Promise<void>;
}

export interface AuthorizationMiddlewareOptions {
  permission: string;
  resource: string;
  authorizationService: AuthorizationService;
  auditWriter: AuthorizationAuditWriter;
}

function getPrincipal(
  response: Response,
): AuthenticatedPrincipal | undefined {
  const principal = response.locals.authenticatedPrincipal as
    | AuthenticatedPrincipal
    | undefined;

  if (
    !principal ||
    principal.authenticated !== true ||
    typeof principal.actorId !== "string" ||
    principal.actorId.trim().length === 0 ||
    typeof principal.identityId !== "string" ||
    principal.identityId.trim().length === 0
  ) {
    return undefined;
  }

  return principal;
}

function getRequestId(request: Request): string | undefined {
  const requestId = request.headers["x-request-id"];

  if (
    typeof requestId === "string" &&
    requestId.length > 0 &&
    requestId.length <= 128
  ) {
    return requestId;
  }

  return undefined;
}

export function authorize(
  options: AuthorizationMiddlewareOptions,
): RequestHandler {
  if (!options.permission.trim()) {
    throw new Error("Authorization permission is required.");
  }

  if (!options.resource.trim()) {
    throw new Error("Authorization resource is required.");
  }

  return async (
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    const principal = getPrincipal(response);

    if (!principal) {
      response.status(401).json({
        status: "unauthorized",
        message: "A trusted authenticated identity is required.",
      });
      return;
    }

    let decision: AuthorizationResult;

    try {
      decision = await options.authorizationService.authorize({
        actorId: principal.actorId,
        identityId: principal.identityId,
        permission: options.permission,
        resource: options.resource,
      });
    } catch {
      response.status(503).json({
        status: "authorization_unavailable",
        message: "Authorization could not be verified.",
      });
      return;
    }

    const event: AuthorizationAuditEvent = {
      eventType: decision.allowed
        ? "authorization.allowed"
        : "authorization.denied",
      actorId: principal.actorId,
      identityId: principal.identityId,
      permission: options.permission,
      resource: options.resource,
      decision: decision.allowed ? "allowed" : "denied",
      reasonCode: decision.reasonCode,
      occurredAt: new Date().toISOString(),
      ...(decision.delegationId
        ? { delegationId: decision.delegationId }
        : {}),
      ...(getRequestId(request)
        ? { requestId: getRequestId(request) }
        : {}),
    };

    try {
      await options.auditWriter.record(event);
    } catch {
      response.status(503).json({
        status: "audit_unavailable",
        message: "The authorization decision could not be recorded.",
      });
      return;
    }

    if (!decision.allowed) {
      response.status(403).json({
        status: "forbidden",
        message: "The requested action is not authorized.",
        reasonCode: decision.reasonCode,
      });
      return;
    }

    next();
  };
}
```
