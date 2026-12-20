```typescript
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  GovernanceValidator,
  type GovernanceValidationRequest
} from "../governance-validator.js";

import { PolicyVersioning } from "../policy-versioning.js";
import type { AuthorityRegistry } from "../authority-registry.js";

describe("GovernanceValidator integration", () => {
  let policies: PolicyVersioning;
  let getActor: ReturnType<typeof vi.fn>;
  let authorityRegistry: AuthorityRegistry;
  let validator: GovernanceValidator;

  const validRequest: GovernanceValidationRequest = {
    actorId: "executive-001",
    policyId: "EXECUTIVE-OPERATIONS",
    operation: "APPROVE_PROGRAM",
    humanApprovalVerified: true,
    delegationVerified: true
  };

  beforeEach(() => {
    policies = new PolicyVersioning({
      requireHumanApproval: true
    });

    policies.publish({
      document: {
        policyId: "EXECUTIVE-OPERATIONS",
        name: "Executive Operations Policy",
        version: "1.0.0",
        content: "Authorized executive operations policy."
      },
      actorId: "executive-001",
      humanApprovalVerified: true,
      activate: true
    });

    getActor = vi.fn().mockReturnValue({
      identityId: "executive-001",
      status: "ACTIVE"
    });

    // GovernanceValidator currently expects getActor().
    // The current AuthorityRegistry source exposes get(), not getActor().
    // This adapter keeps the test focused on validator behavior while
    // that interface mismatch is corrected.
    authorityRegistry = {
      getActor
    } as unknown as AuthorityRegistry;

    validator = new GovernanceValidator(
      policies,
      authorityRegistry
    );
  });

  it("authorizes a request when every required check passes", () => {
    const result = validator.validate(validRequest);

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
    expect(result.actorId).toBe("executive-001");
    expect(result.policyId).toBe("EXECUTIVE-OPERATIONS");
    expect(result.policyVersion).toBe("1.0.0");
    expect(result.checks.every((check) => check.passed)).toBe(true);
  });

  it("rejects a request when the actor identity is missing", () => {
    const result = validator.validate({
      ...validRequest,
      actorId: ""
    });

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find((check) => check.checkId === "ACTOR_IDENTITY")
        ?.passed
    ).toBe(false);
  });

  it("rejects a request when the policy does not exist", () => {
    const result = validator.validate({
      ...validRequest,
      policyId: "UNKNOWN-POLICY"
    });

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find((check) => check.checkId === "POLICY_EXISTS")
        ?.passed
    ).toBe(false);
  });

  it("requires human approval by default", () => {
    const result = validator.validate({
      ...validRequest,
      humanApprovalVerified: false
    });

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find((check) => check.checkId === "HUMAN_APPROVAL")
        ?.passed
    ).toBe(false);
  });

  it("requires verified delegation by default", () => {
    const result = validator.validate({
      ...validRequest,
      delegationVerified: false
    });

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find((check) => check.checkId === "DELEGATION")
        ?.passed
    ).toBe(false);
  });

  it("rejects an actor not found in the authority registry", () => {
    getActor.mockReturnValue(undefined);

    const result = validator.validate(validRequest);

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "AUTHORITY_REGISTRATION"
      )?.passed
    ).toBe(false);
  });

  it("handles authority registry lookup errors as a failed check", () => {
    getActor.mockImplementation(() => {
      throw new Error("Registry unavailable");
    });

    const result = validator.validate(validRequest);

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "AUTHORITY_REGISTRATION"
      )?.passed
    ).toBe(false);
  });

  it("requires the requested policy version to exist", () => {
    const result = validator.validate({
      ...validRequest,
      requiredPolicyVersion: "9.9.9"
    });

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);
    expect(result.policyVersion).toBeUndefined();
  });

  it("requires the selected policy version to be active", () => {
    policies.publish({
      document: {
        policyId: "EXECUTIVE-OPERATIONS",
        name: "Executive Operations Policy",
        version: "1.1.0",
        content: "Updated executive operations policy."
      },
      actorId: "executive-001",
      humanApprovalVerified: true,
      activate: false
    });

    const result = validator.validate({
      ...validRequest,
      requiredPolicyVersion: "1.1.0"
    });

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find((check) => check.checkId === "POLICY_ACTIVE")
        ?.passed
    ).toBe(false);
  });

  it("rejects an operation with no description", () => {
    const result = validator.validate({
      ...validRequest,
      operation: ""
    });

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find((check) => check.checkId === "OPERATION_DEFINED")
        ?.passed
    ).toBe(false);
  });

  it("returns a validation timestamp", () => {
    const result = validator.validate(validRequest);

    expect(Number.isNaN(Date.parse(result.validatedAt))).toBe(false);
  });

  it("records a result for each governance check", () => {
    const result = validator.validate(validRequest);

    expect(result.checks.length).toBe(7);

    for (const check of result.checks) {
      expect(check.checkId).toBeTruthy();
      expect(check.name).toBeTruthy();
      expect(typeof check.passed).toBe("boolean");
      expect(check.message).toBeTruthy();
    }
  });

  it("can disable human approval and delegation requirements explicitly", () => {
    const relaxedValidator = new GovernanceValidator(
      policies,
      authorityRegistry,
      {
        requireHumanApproval: false,
        requireDelegation: false
      }
    );

    const result = relaxedValidator.validate({
      ...validRequest,
      humanApprovalVerified: false,
      delegationVerified: false
    });

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
  });
});
```
