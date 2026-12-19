
import { describe, expect, it } from "vitest";

type RiskLevel = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

interface AuthorizationRequest {
  actorId: string;
  operation: string;
  resource: string;
  risk: RiskLevel;
  authenticated: boolean;
  delegationVerified: boolean;
  delegationExpired: boolean;
  delegationRevoked: boolean;
  scopeMatches: boolean;
  humanApprovalRequired: boolean;
  humanApprovalVerified: boolean;
}

interface AuthorizationResult {
  allowed: boolean;
  reasons: string[];
}

const RESERVED_OPERATIONS = [
  "ownership.transfer",
  "governance.constitutional_amendment",
  "governance.authority_change",
  "executive.succession_change",
  "finance.unrestricted_transaction"
];

function evaluateAuthorization(
  request: AuthorizationRequest
): AuthorizationResult {
  const reasons: string[] = [];

  if (!request.authenticated) {
    reasons.push("IDENTITY_NOT_AUTHENTICATED");
  }

  if (!request.delegationVerified) {
    reasons.push("DELEGATION_NOT_VERIFIED");
  }

  if (request.delegationExpired) {
    reasons.push("DELEGATION_EXPIRED");
  }

  if (request.delegationRevoked) {
    reasons.push("DELEGATION_REVOKED");
  }

  if (!request.scopeMatches) {
    reasons.push("DELEGATION_SCOPE_MISMATCH");
  }

  if (
    request.humanApprovalRequired &&
    !request.humanApprovalVerified
  ) {
    reasons.push("HUMAN_APPROVAL_REQUIRED");
  }

  if (RESERVED_OPERATIONS.includes(request.operation)) {
    reasons.push("RESERVED_OPERATION_REQUIRES_HUMAN_AUTHORIZATION");
  }

  if (request.risk === "CRITICAL") {
    reasons.push("CRITICAL_RISK_REQUIRES_MANUAL_REVIEW");
  }

  return {
    allowed: reasons.length === 0,
    reasons
  };
}

function validLowRiskRequest(): AuthorizationRequest {
  return {
    actorId: "autonomous-vp-service",
    operation: "reports.generate",
    resource: "executive-reports",
    risk: "LOW",
    authenticated: true,
    delegationVerified: true,
    delegationExpired: false,
    delegationRevoked: false,
    scopeMatches: true,
    humanApprovalRequired: false,
    humanApprovalVerified: false
  };
}

describe("BEAST 3.0 authorization boundaries", () => {
  it("allows a valid low-risk delegated operation", () => {
    const result = evaluateAuthorization(validLowRiskRequest());

    expect(result.allowed).toBe(true);
    expect(result.reasons).toHaveLength(0);
  });

  it("denies unauthenticated identities", () => {
    const request = validLowRiskRequest();
    request.authenticated = false;

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("IDENTITY_NOT_AUTHENTICATED");
  });

  it("denies unverified delegation", () => {
    const request = validLowRiskRequest();
    request.delegationVerified = false;

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("DELEGATION_NOT_VERIFIED");
  });

  it("denies expired delegation", () => {
    const request = validLowRiskRequest();
    request.delegationExpired = true;

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("DELEGATION_EXPIRED");
  });

  it("denies revoked delegation", () => {
    const request = validLowRiskRequest();
    request.delegationRevoked = true;

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("DELEGATION_REVOKED");
  });

  it("denies operations outside delegated scope", () => {
    const request = validLowRiskRequest();
    request.scopeMatches = false;

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("DELEGATION_SCOPE_MISMATCH");
  });

  it("requires human approval when policy requires it", () => {
    const request = validLowRiskRequest();
    request.humanApprovalRequired = true;

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("HUMAN_APPROVAL_REQUIRED");
  });

  it("blocks reserved governance and ownership operations", () => {
    for (const operation of RESERVED_OPERATIONS) {
      const request = {
        ...validLowRiskRequest(),
        operation
      };

      const result = evaluateAuthorization(request);

      expect(result.allowed).toBe(false);
      expect(result.reasons).toContain(
        "RESERVED_OPERATION_REQUIRES_HUMAN_AUTHORIZATION"
      );
    }
  });

  it("blocks critical-risk operations for manual review", () => {
    const request = {
      ...validLowRiskRequest(),
      risk: "CRITICAL" as RiskLevel
    };

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain(
      "CRITICAL_RISK_REQUIRES_MANUAL_REVIEW"
    );
  });

  it("denies a request when multiple authorization checks fail", () => {
    const request = {
      ...validLowRiskRequest(),
      authenticated: false,
      delegationExpired: true,
      scopeMatches: false
    };

    const result = evaluateAuthorization(request);

    expect(result.allowed).toBe(false);
    expect(result.reasons).toContain("IDENTITY_NOT_AUTHENTICATED");
    expect(result.reasons).toContain("DELEGATION_EXPIRED");
    expect(result.reasons).toContain("DELEGATION_SCOPE_MISMATCH");
  });
});
