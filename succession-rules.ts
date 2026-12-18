export type ExecutiveAvailability =
  | "AVAILABLE"
  | "UNAVAILABLE"
  | "UNKNOWN"
  | "UNVERIFIED";

export type SuccessionStatus =
  | "INACTIVE"
  | "PENDING_VERIFICATION"
  | "ACTIVE"
  | "SUSPENDED"
  | "EXPIRED";

export type SuccessionDecision =
  | "MAINTAIN_EXECUTIVE_CONTROL"
  | "ACTIVATE_LIMITED_CONTINUITY"
  | "REQUIRE_HUMAN_REVIEW"
  | "SUSPEND_AUTOMATED_EXECUTION";

export interface ExecutiveStatus {
  executiveIdentity: string;
  availability: ExecutiveAvailability;
  verified: boolean;
  checkedAt: string;
  verificationExpiresAt: string;
}

export interface SuccessionAuthorization {
  successionId: string;
  primaryExecutiveIdentity: string;
  successorIdentity: string;
  successorRole: string;
  permittedAuthorities: string[];
  prohibitedAuthorities: string[];
  status: SuccessionStatus;
  effectiveFrom: string;
  effectiveUntil: string;
  authorizationReference: string;
  humanAuthorizationVerified: boolean;
}

export interface SuccessionEvaluation {
  decision: SuccessionDecision;
  reason: string;
  successorIdentity?: string;
  permittedAuthorities: string[];
  evaluatedAt: string;
}

export interface SuccessionEvaluationInput {
  executiveStatus: ExecutiveStatus;
  authorization?: SuccessionAuthorization;
  requestedAuthority?: string;
  currentTime?: string;
}

const ALWAYS_PROHIBITED = new Set([
  "UNRESTRICTED_FINANCIAL_CONTROL",
  "OWNERSHIP_TRANSFER",
  "UNRESTRICTED_LEGAL_AUTHORITY",
  "GOVERNANCE_AMENDMENT",
  "PERMANENT_EVIDENCE_DELETION",
  "AUDIT_DISABLEMENT",
  "UNRESTRICTED_EXECUTIVE_CONTROL"
]);

export class SuccessionRules {
  evaluate(input: SuccessionEvaluationInput): SuccessionEvaluation {
    const evaluatedAt = input.currentTime ?? new Date().toISOString();

    if (!this.isValidInput(input, evaluatedAt)) {
      return this.result(
        "SUSPEND_AUTOMATED_EXECUTION",
        "INVALID_OR_UNVERIFIED_EXECUTIVE_STATUS",
        evaluatedAt
      );
    }

    const executive = input.executiveStatus;

    if (
      executive.availability === "AVAILABLE" &&
      executive.verified
    ) {
      return this.result(
        "MAINTAIN_EXECUTIVE_CONTROL",
        "PRIMARY_EXECUTIVE_VERIFIED_AVAILABLE",
        evaluatedAt
      );
    }

    if (
      executive.availability !== "UNAVAILABLE" ||
      !executive.verified
    ) {
      return this.result(
        "REQUIRE_HUMAN_REVIEW",
        "EXECUTIVE_UNAVAILABILITY_NOT_CONFIRMED",
        evaluatedAt
      );
    }

    const authorization = input.authorization;

    if (!authorization) {
      return this.result(
        "SUSPEND_AUTOMATED_EXECUTION",
        "NO_SUCCESSION_AUTHORIZATION_FOUND",
        evaluatedAt
      );
    }

    const validation = this.validateAuthorization(
      authorization,
      executive.executiveIdentity,
      evaluatedAt
    );

    if (!validation.valid) {
      return this.result(
        "SUSPEND_AUTOMATED_EXECUTION",
        validation.reason,
        evaluatedAt
      );
    }

    if (input.requestedAuthority) {
      if (
        ALWAYS_PROHIBITED.has(input.requestedAuthority) ||
        authorization.prohibitedAuthorities.includes(
          input.requestedAuthority
        )
      ) {
        return this.result(
          "REQUIRE_HUMAN_REVIEW",
          "REQUESTED_AUTHORITY_IS_PROHIBITED",
          evaluatedAt
        );
      }

      if (
        !authorization.permittedAuthorities.includes(
          input.requestedAuthority
        )
      ) {
        return this.result(
          "REQUIRE_HUMAN_REVIEW",
          "REQUESTED_AUTHORITY_NOT_DELEGATED",
          evaluatedAt
        );
      }
    }

    return {
      decision: "ACTIVATE_LIMITED_CONTINUITY",
      reason: "VERIFIED_SUCCESSION_AUTHORIZATION_ACTIVE",
      successorIdentity: authorization.successorIdentity,
      permittedAuthorities: authorization.permittedAuthorities.filter(
        (authority) => !ALWAYS_PROHIBITED.has(authority)
      ),
      evaluatedAt
    };
  }

  private validateAuthorization(
    authorization: SuccessionAuthorization,
    executiveIdentity: string,
    currentTime: string
  ): { valid: boolean; reason: string } {
    if (authorization.status !== "ACTIVE") {
      return {
        valid: false,
        reason: "SUCCESSION_AUTHORIZATION_NOT_ACTIVE"
      };
    }

    if (!authorization.humanAuthorizationVerified) {
      return {
        valid: false,
        reason: "HUMAN_SUCCESSION_AUTHORIZATION_NOT_VERIFIED"
      };
    }

    if (
      authorization.primaryExecutiveIdentity !== executiveIdentity
    ) {
      return {
        valid: false,
        reason: "PRIMARY_EXECUTIVE_IDENTITY_MISMATCH"
      };
    }

    if (
      !authorization.successorIdentity.trim() ||
      !authorization.authorizationReference.trim()
    ) {
      return {
        valid: false,
        reason: "SUCCESSION_IDENTITY_OR_REFERENCE_MISSING"
      };
    }

    const now = Date.parse(currentTime);
    const start = Date.parse(authorization.effectiveFrom);
    const end = Date.parse(authorization.effectiveUntil);

    if (
      !Number.isFinite(now) ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      now < start ||
      now >= end
    ) {
      return {
        valid: false,
        reason: "SUCCESSION_AUTHORIZATION_OUTSIDE_VALIDITY_PERIOD"
      };
    }

    if (authorization.permittedAuthorities.length === 0) {
      return {
        valid: false,
        reason: "NO_SUCCESSION_AUTHORITIES_CONFIGURED"
      };
    }

    if (
      authorization.permittedAuthorities.some((authority) =>
        ALWAYS_PROHIBITED.has(authority)
      )
    ) {
      return {
        valid: false,
        reason: "SUCCESSION_CONTAINS_PROHIBITED_AUTHORITY"
      };
    }

    return {
      valid: true,
      reason: "SUCCESSION_AUTHORIZATION_VALID"
    };
  }

  private isValidInput(
    input: SuccessionEvaluationInput,
    currentTime: string
  ): boolean {
    const executive = input?.executiveStatus;

    if (!executive) {
      return false;
    }

    const validAvailability: ExecutiveAvailability[] = [
      "AVAILABLE",
      "UNAVAILABLE",
      "UNKNOWN",
      "UNVERIFIED"
    ];

    if (
      !executive.executiveIdentity?.trim() ||
      !validAvailability.includes(executive.availability) ||
      typeof executive.verified !== "boolean" ||
      !Number.isFinite(Date.parse(executive.checkedAt)) ||
      !Number.isFinite(Date.parse(executive.verificationExpiresAt)) ||
      !Number.isFinite(Date.parse(currentTime))
    ) {
      return false;
    }

    const checkedAt = Date.parse(executive.checkedAt);
    const verificationExpiresAt = Date.parse(
      executive.verificationExpiresAt
    );
    const now = Date.parse(currentTime);

    return (
      checkedAt <= now &&
      now < verificationExpiresAt
    );
  }

  private result(
    decision: SuccessionDecision,
    reason: string,
    evaluatedAt: string
  ): SuccessionEvaluation {
    return {
      decision,
      reason,
      permittedAuthorities: [],
      evaluatedAt
    };
  }
}
