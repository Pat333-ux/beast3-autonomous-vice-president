export type AuthorizationRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type AuthorizationDecision =
  | "AUTHORIZED"
  | "DENIED"
  | "HUMAN_REVIEW_REQUIRED";

export interface AuthorizationRequest {
  actorId: string;
  operation: string;
  resource: string;
  risk: AuthorizationRisk;
  requestedAt: string;
  delegationReference?: string;
}

export interface AuthorizationPolicy {
  operation: string;
  allowedActors: string[];
  maximumRisk: AuthorizationRisk;
  requiresHumanApproval: boolean;
  enabled: boolean;
}

export interface AuthorizationResult {
  decision: AuthorizationDecision;
  actorId: string;
  operation: string;
  reason: string;
  checkedAt: string;
  policyMatched: boolean;
}

export class AuthorizationChecker {
  private policies = new Map<string, AuthorizationPolicy>();

  private readonly riskWeights: Record<AuthorizationRisk, number> = {
    LOW: 1,
    MEDIUM: 2,
    HIGH: 3,
    CRITICAL: 4
  };

  registerPolicy(policy: AuthorizationPolicy): void {
    if (!policy.operation.trim()) {
      throw new Error("Policy operation is required.");
    }

    if (this.policies.has(policy.operation)) {
      throw new Error(
        `Authorization policy already exists: ${policy.operation}`
      );
    }

    this.policies.set(
      policy.operation,
      structuredClone(policy)
    );
  }

  check(request: AuthorizationRequest): AuthorizationResult {
    const checkedAt = new Date().toISOString();

    if (
      !request.actorId.trim() ||
      !request.operation.trim() ||
      !request.resource.trim()
    ) {
      return this.result(
        request,
        "DENIED",
        "Actor, operation, and resource are required.",
        checkedAt,
        false
      );
    }

    if (Number.isNaN(Date.parse(request.requestedAt))) {
      return this.result(
        request,
        "DENIED",
        "Request timestamp is invalid.",
        checkedAt,
        false
      );
    }

    const policy = this.policies.get(request.operation);

    if (!policy || !policy.enabled) {
      return this.result(
        request,
        "DENIED",
        "No enabled authorization policy exists.",
        checkedAt,
        false
      );
    }

    if (!policy.allowedActors.includes(request.actorId)) {
      return this.result(
        request,
        "DENIED",
        "Actor is not listed in the authorization policy.",
        checkedAt,
        true
      );
    }

    if (
      this.riskWeights[request.risk] >
      this.riskWeights[policy.maximumRisk]
    ) {
      return this.result(
        request,
        "DENIED",
        "Requested risk exceeds the policy's maximum permitted risk.",
        checkedAt,
        true
      );
    }

    if (policy.requiresHumanApproval) {
      return this.result(
        request,
        "HUMAN_REVIEW_REQUIRED",
        "This operation requires independent human approval.",
        checkedAt,
        true
      );
    }

    if (!request.delegationReference) {
      return this.result(
        request,
        "DENIED",
        "A valid delegation reference is required.",
        checkedAt,
        true
      );
    }

    return this.result(
      request,
      "AUTHORIZED",
      "Request meets the configured policy checks.",
      checkedAt,
      true
    );
  }

  getPolicy(operation: string): AuthorizationPolicy | undefined {
    const policy = this.policies.get(operation);

    return policy ? structuredClone(policy) : undefined;
  }

  listPolicies(): AuthorizationPolicy[] {
    return Array.from(this.policies.values()).map((policy) =>
      structuredClone(policy)
    );
  }

  private result(
    request: AuthorizationRequest,
    decision: AuthorizationDecision,
    reason: string,
    checkedAt: string,
    policyMatched: boolean
  ): AuthorizationResult {
    return {
      decision,
      actorId: request.actorId,
      operation: request.operation,
      reason,
      checkedAt,
      policyMatched
    };
  }
}
