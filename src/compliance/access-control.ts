
import { randomUUID } from "node:crypto";

export type AccessRole =
  | "EXECUTIVE_GOVERNING_OFFICER"
  | "VICE_PRESIDENT_SYSTEM"
  | "AUTHORIZED_EXECUTIVE"
  | "DEPARTMENT_DIRECTOR"
  | "FINANCE_OFFICER"
  | "COMPLIANCE_OFFICER"
  | "AUDITOR"
  | "OPERATIONS_MANAGER"
  | "PROGRAM_MANAGER"
  | "READ_ONLY_OBSERVER";

export type AccessAction =
  | "READ"
  | "CREATE"
  | "UPDATE"
  | "DELETE"
  | "APPROVE"
  | "EXECUTE"
  | "EXPORT"
  | "ADMINISTER";

export type AccessDecision =
  | "ALLOW"
  | "DENY"
  | "HUMAN_APPROVAL_REQUIRED";

export interface AccessIdentity {
  actorId: string;
  roles: AccessRole[];
  departments: string[];
  authenticated: boolean;
  active: boolean;
  mfaVerified: boolean;
  credentialExpiresAt: string;
}

export interface AccessResource {
  resourceId: string;
  domain:
    | "EXECUTIVE"
    | "GOVERNANCE"
    | "FINANCE"
    | "OPERATIONS"
    | "PROGRAMS"
    | "COMPLIANCE"
    | "AUDIT"
    | "SYSTEM";
  department: string;
  classification:
    | "PUBLIC"
    | "INTERNAL"
    | "CONFIDENTIAL"
    | "RESTRICTED";
}

export interface AccessRequest {
  identity: AccessIdentity;
  resource: AccessResource;
  action: AccessAction;
  purpose: string;
  requestedAt?: string;
}

export interface AccessControlResult {
  decision: AccessDecision;
  decisionId: string;
  actorId: string;
  resourceId: string;
  action: AccessAction;
  reasons: string[];
  evaluatedAt: string;
  policyVersion: string;
}

export interface AccessControlConfig {
  enabled: boolean;
  requireMFAForSensitiveActions: boolean;
  requireMFAForRestrictedResources: boolean;
  requireHumanApprovalForAdministrativeActions: boolean;
  allowVicePresidentSystemToApproveReservedActions: boolean;
}

const DEFAULT_CONFIG: AccessControlConfig = {
  enabled: true,
  requireMFAForSensitiveActions: true,
  requireMFAForRestrictedResources: true,
  requireHumanApprovalForAdministrativeActions: true,
  allowVicePresidentSystemToApproveReservedActions: false
};

const ROLE_PERMISSIONS: Record<
  AccessRole,
  Partial<Record<AccessResource["domain"], AccessAction[]>>
> = {
  EXECUTIVE_GOVERNING_OFFICER: {
    EXECUTIVE: ["READ", "CREATE", "UPDATE", "APPROVE", "EXECUTE", "EXPORT", "ADMINISTER"],
    GOVERNANCE: ["READ", "CREATE", "UPDATE", "APPROVE", "EXECUTE", "EXPORT", "ADMINISTER"],
    FINANCE: ["READ", "CREATE", "UPDATE", "APPROVE", "EXECUTE", "EXPORT", "ADMINISTER"],
    OPERATIONS: ["READ", "CREATE", "UPDATE", "APPROVE", "EXECUTE", "EXPORT", "ADMINISTER"],
    PROGRAMS: ["READ", "CREATE", "UPDATE", "APPROVE", "EXECUTE", "EXPORT", "ADMINISTER"],
    COMPLIANCE: ["READ", "CREATE", "UPDATE", "APPROVE", "EXPORT", "ADMINISTER"],
    AUDIT: ["READ", "EXPORT"],
    SYSTEM: ["READ", "ADMINISTER"]
  },
  VICE_PRESIDENT_SYSTEM: {
    EXECUTIVE: ["READ", "CREATE", "UPDATE"],
    GOVERNANCE: ["READ"],
    FINANCE: ["READ"],
    OPERATIONS: ["READ", "CREATE", "UPDATE", "EXECUTE"],
    PROGRAMS: ["READ", "CREATE", "UPDATE"],
    COMPLIANCE: ["READ"],
    AUDIT: ["READ"],
    SYSTEM: ["READ"]
  },
  AUTHORIZED_EXECUTIVE: {
    EXECUTIVE: ["READ", "CREATE", "UPDATE"],
    GOVERNANCE: ["READ", "CREATE"],
    FINANCE: ["READ"],
    OPERATIONS: ["READ", "CREATE", "UPDATE"],
    PROGRAMS: ["READ", "CREATE", "UPDATE"],
    COMPLIANCE: ["READ"],
    AUDIT: ["READ"]
  },
  DEPARTMENT_DIRECTOR: {
    EXECUTIVE: ["READ"],
    OPERATIONS: ["READ", "CREATE", "UPDATE"],
    PROGRAMS: ["READ", "CREATE", "UPDATE"],
    FINANCE: ["READ"]
  },
  FINANCE_OFFICER: {
    FINANCE: ["READ", "CREATE", "UPDATE", "EXPORT"],
    AUDIT: ["READ"],
    OPERATIONS: ["READ"]
  },
  COMPLIANCE_OFFICER: {
    COMPLIANCE: ["READ", "CREATE", "UPDATE", "EXPORT"],
    AUDIT: ["READ", "EXPORT"],
    SYSTEM: ["READ"]
  },
  AUDITOR: {
    EXECUTIVE: ["READ"],
    GOVERNANCE: ["READ"],
    FINANCE: ["READ", "EXPORT"],
    OPERATIONS: ["READ"],
    PROGRAMS: ["READ"],
    COMPLIANCE: ["READ", "EXPORT"],
    AUDIT: ["READ", "EXPORT"]
  },
  OPERATIONS_MANAGER: {
    OPERATIONS: ["READ", "CREATE", "UPDATE", "EXECUTE"],
    PROGRAMS: ["READ"],
    SYSTEM: ["READ"]
  },
  PROGRAM_MANAGER: {
    PROGRAMS: ["READ", "CREATE", "UPDATE"],
    OPERATIONS: ["READ"]
  },
  READ_ONLY_OBSERVER: {
    EXECUTIVE: ["READ"],
    GOVERNANCE: ["READ"],
    OPERATIONS: ["READ"],
    PROGRAMS: ["READ"]
  }
};

const RESERVED_ACTIONS: AccessAction[] = [
  "APPROVE",
  "EXECUTE",
  "DELETE",
  "ADMINISTER"
];

export class AccessControl {
  private readonly config: AccessControlConfig;
  private readonly policyVersion = "1.0.0";

  constructor(
    config: Partial<AccessControlConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  evaluate(request: AccessRequest): AccessControlResult {
    const reasons: string[] = [];

    const result = (
      decision: AccessDecision
    ): AccessControlResult => ({
      decision,
      decisionId: randomUUID(),
      actorId: request.identity.actorId,
      resourceId: request.resource.resourceId,
      action: request.action,
      reasons,
      evaluatedAt: new Date().toISOString(),
      policyVersion: this.policyVersion
    });

    if (!this.config.enabled) {
      reasons.push("Access control is disabled.");
      return result("DENY");
    }

    const identity = request.identity;
    const resource = request.resource;

    if (!identity.actorId.trim()) {
      reasons.push("Actor identity is missing.");
      return result("DENY");
    }

    if (!identity.authenticated || !identity.active) {
      reasons.push("Identity is unauthenticated or inactive.");
      return result("DENY");
    }

    const credentialExpiry = Date.parse(
      identity.credentialExpiresAt
    );

    if (
      !Number.isFinite(credentialExpiry) ||
      credentialExpiry <= Date.now()
    ) {
      reasons.push("Credential is expired or invalid.");
      return result("DENY");
    }

    if (
      !resource.resourceId.trim() ||
      !request.purpose.trim()
    ) {
      reasons.push("Resource identity and access purpose are required.");
      return result("DENY");
    }

    const sensitive =
      RESERVED_ACTIONS.includes(request.action);

    if (
      sensitive &&
      this.config.requireMFAForSensitiveActions &&
      !identity.mfaVerified
    ) {
      reasons.push("MFA is required for sensitive actions.");
      return result("DENY");
    }

    if (
      resource.classification === "RESTRICTED" &&
      this.config.requireMFAForRestrictedResources &&
      !identity.mfaVerified
    ) {
      reasons.push("MFA is required for restricted resources.");
      return result("DENY");
    }

    const hasPermission = identity.roles.some((role) => {
      const permissions = ROLE_PERMISSIONS[role];
      return permissions?.[resource.domain]?.includes(
        request.action
      ) ?? false;
    });

    if (!hasPermission) {
      reasons.push(
        "No assigned role permits this resource action."
      );
      return result("DENY");
    }

    if (
      resource.department &&
      !identity.departments.includes(resource.department) &&
      !identity.roles.includes("EXECUTIVE_GOVERNING_OFFICER")
    ) {
      reasons.push(
        "Actor is outside the resource department scope."
      );
      return result("DENY");
    }

    if (
      request.action === "ADMINISTER" &&
      this.config.requireHumanApprovalForAdministrativeActions
    ) {
      reasons.push(
        "Administrative changes require separate human authorization."
      );
      return result("HUMAN_APPROVAL_REQUIRED");
    }

    if (
      identity.roles.includes("VICE_PRESIDENT_SYSTEM") &&
      RESERVED_ACTIONS.includes(request.action) &&
      !this.config.allowVicePresidentSystemToApproveReservedActions
    ) {
      reasons.push(
        "The Vice President system cannot independently perform reserved actions."
      );
      return result("HUMAN_APPROVAL_REQUIRED");
    }

    reasons.push(
      "Role and scope checks passed. Downstream authorization and audit verification remain required."
    );

    return result("ALLOW");
  }
}
