
import {
  NextFunction,
  Request,
  Response,
} from "express";

import { AuthenticatedRole } from "./authentication";

export type AuthorizationResource =
  | "EXECUTIVE"
  | "OPERATIONS"
  | "APPROVALS"
  | "GOVERNANCE"
  | "GITHUB"
  | "AUDIT"
  | "FINANCE"
  | "COMPLIANCE"
  | "SECURITY";

export type AuthorizationAction =
  | "READ"
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "APPROVE"
  | "EXECUTE"
  | "ADMINISTER"
  | "EXPORT";

export interface AuthorizationRequirement {
  resource: AuthorizationResource;
  action: AuthorizationAction;
  requiredScopes?: string[];
  organizationId?: string;
  requireHumanApproval?: boolean;
  allowVicePresident?: boolean;
}

export interface AuthorizationDecision {
  allowed: boolean;
  reason: string;
  actorId: string;
  resource: AuthorizationResource;
  action: AuthorizationAction;
  evaluatedAt: string;
}

interface RolePermission {
  resource: AuthorizationResource;
  actions: AuthorizationAction[];
}

const ROLE_PERMISSIONS: Record<
  AuthenticatedRole,
  RolePermission[]
> = {
  GOVERNING_OFFICER: [
    {
      resource: "EXECUTIVE",
      actions: ["READ", "CREATE", "UPDATE", "ADMINISTER"],
    },
    {
      resource: "OPERATIONS",
      actions: ["READ", "CREATE", "UPDATE", "DELETE", "EXECUTE"],
    },
    {
      resource: "APPROVALS",
      actions: ["READ", "CREATE", "UPDATE", "APPROVE"],
    },
    {
      resource: "GOVERNANCE",
      actions: ["READ", "CREATE", "UPDATE", "APPROVE", "ADMINISTER"],
    },
    {
      resource: "GITHUB",
      actions: ["READ", "CREATE", "UPDATE", "DELETE", "ADMINISTER"],
    },
    {
      resource: "AUDIT",
      actions: ["READ", "EXPORT"],
    },
    {
      resource: "FINANCE",
      actions: ["READ", "CREATE", "UPDATE", "APPROVE"],
    },
    {
      resource: "COMPLIANCE",
      actions: ["READ", "CREATE", "UPDATE", "APPROVE", "ADMINISTER"],
    },
    {
      resource: "SECURITY",
      actions: ["READ", "CREATE", "UPDATE", "ADMINISTER"],
    },
  ],

  EXECUTIVE_ADMIN: [
    {
      resource: "EXECUTIVE",
      actions: ["READ", "UPDATE"],
    },
    {
      resource: "OPERATIONS",
      actions: ["READ", "CREATE", "UPDATE"],
    },
    {
      resource: "APPROVALS",
      actions: ["READ", "CREATE", "UPDATE"],
    },
    {
      resource: "GOVERNANCE",
      actions: ["READ", "CREATE", "UPDATE"],
    },
    {
      resource: "GITHUB",
      actions: ["READ"],
    },
    {
      resource: "AUDIT",
      actions: ["READ"],
    },
    {
      resource: "FINANCE",
      actions: ["READ"],
    },
    {
      resource: "COMPLIANCE",
      actions: ["READ", "UPDATE"],
    },
    {
      resource: "SECURITY",
      actions: ["READ"],
    },
  ],

  VICE_PRESIDENT: [
    {
      resource: "EXECUTIVE",
      actions: ["READ"],
    },
    {
      resource: "OPERATIONS",
      actions: ["READ", "CREATE", "UPDATE"],
    },
    {
      resource: "APPROVALS",
      actions: ["READ", "CREATE"],
    },
    {
      resource: "GOVERNANCE",
      actions: ["READ"],
    },
    {
      resource: "GITHUB",
      actions: ["READ"],
    },
    {
      resource: "AUDIT",
      actions: ["READ"],
    },
    {
      resource: "FINANCE",
      actions: ["READ"],
    },
    {
      resource: "COMPLIANCE",
      actions: ["READ"],
    },
    {
      resource: "SECURITY",
      actions: ["READ"],
    },
  ],

  OPERATIONS: [
    {
      resource: "OPERATIONS",
      actions: ["READ", "CREATE", "UPDATE"],
    },
    {
      resource: "APPROVALS",
      actions: ["READ", "CREATE"],
    },
  ],

  AUDITOR: [
    {
      resource: "EXECUTIVE",
      actions: ["READ"],
    },
    {
      resource: "OPERATIONS",
      actions: ["READ"],
    },
    {
      resource: "APPROVALS",
      actions: ["READ"],
    },
    {
      resource: "GOVERNANCE",
      actions: ["READ"],
    },
    {
      resource: "GITHUB",
      actions: ["READ"],
    },
    {
      resource: "AUDIT",
      actions: ["READ", "EXPORT"],
    },
    {
      resource: "FINANCE",
      actions: ["READ"],
    },
    {
      resource: "COMPLIANCE",
      actions: ["READ"],
    },
    {
      resource: "SECURITY",
      actions: ["READ"],
    },
  ],

  SYSTEM_SERVICE: [
    {
      resource: "OPERATIONS",
      actions: ["READ"],
    },
    {
      resource: "AUDIT",
      actions: ["CREATE"],
    },
  ],
};

export class AuthorizationService {
  evaluate(
    request: Request,
    requirement: AuthorizationRequirement
  ): AuthorizationDecision {
    const identity = request.authenticatedIdentity;
    const evaluatedAt = new Date().toISOString();

    const deny = (reason: string): AuthorizationDecision => ({
      allowed: false,
      reason,
      actorId: identity?.actorId ?? "UNAUTHENTICATED",
      resource: requirement.resource,
      action: requirement.action,
      evaluatedAt,
    });

    if (!identity) {
      return deny("Authenticated identity is missing.");
    }

    if (
      requirement.organizationId &&
      identity.organizationId !== requirement.organizationId
    ) {
      return deny("Organization boundary mismatch.");
    }

    if (
      requirement.requireHumanApproval &&
      identity.role !== "GOVERNING_OFFICER"
    ) {
      return deny("An authorized human approval is required.");
    }

    if (
      identity.role === "VICE_PRESIDENT" &&
      requirement.allowVicePresident !== true &&
      requirement.action !== "READ"
    ) {
      return deny(
        "Vice President execution requires explicit delegated permission."
      );
    }

    const permissions = ROLE_PERMISSIONS[identity.role];

    const matchingPermission = permissions.find(
      (permission) =>
        permission.resource === requirement.resource
    );

    if (
      !matchingPermission ||
      !matchingPermission.actions.includes(requirement.action)
    ) {
      return deny("Role does not permit this resource action.");
    }

    const requiredScopes = requirement.requiredScopes ?? [];

    for (const scope of requiredScopes) {
      if (!identity.scopes.includes(scope)) {
        return deny(`Required scope is missing: ${scope}`);
      }
    }

    return {
      allowed: true,
      reason: "Role, organization, and scope checks passed.",
      actorId: identity.actorId,
      resource: requirement.resource,
      action: requirement.action,
      evaluatedAt,
    };
  }
}

export function requireAuthorization(
  service: AuthorizationService,
  requirement: AuthorizationRequirement
) {
  return (
    request: Request,
    response: Response,
    next: NextFunction
  ): void => {
    const decision = service.evaluate(request, requirement);

    if (!decision.allowed) {
      response.status(
        request.authenticatedIdentity ? 403 : 401
      ).json({
        error: "AUTHORIZATION_DENIED",
        message: "The requested operation is not authorized.",
        reason: decision.reason,
      });

      return;
    }

    next();
  };
}
