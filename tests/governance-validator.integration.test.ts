```ts
import { describe, expect, it } from "vitest";

import {
  GovernanceValidator,
  type GovernanceValidationRequest
} from "../governance-validator.js";

import { AuthorityRegistry } from "../authority-registry.js";
import { PolicyVersioning } from "../policy-versioning.js";

const ACTOR_ID = "executive-test-001";
const POLICY_ID = "EXECUTIVE-OPERATIONS";
const POLICY_VERSION = "1.0.0";
const DELEGATION_ID = "DELEGATION-001";
const OPERATION = "executive:operate";

function createPolicyVersioning(): PolicyVersioning {
  const policies = new PolicyVersioning();

  policies.publish({
    document: {
      policyId: POLICY_ID,
      name: "Executive Operations Policy",
      version: POLICY_VERSION,
      content: "Test governance policy."
    },
    actorId: ACTOR_ID,
    humanApprovalVerified: true,
    activate: true
  });

  return policies;
}

function createAuthorityRegistry(): AuthorityRegistry {
  const registry = new AuthorityRegistry();

  registry.register({
    identityId: ACTOR_ID,
    displayName: "Test Executive Operator",
    role: "AUTHORIZED_OPERATOR",
    permissions: [OPERATION],
    delegationId: DELEGATION_ID
  });

  return registry;
}

function createRequest(
  overrides: Partial<GovernanceValidationRequest> = {}
): GovernanceValidationRequest {
  return {
    actorId: ACTOR_ID,
    policyId: POLICY_ID,
    operation: OPERATION,
    humanApprovalVerified: true,
    delegationVerified: true,
    delegationId: DELEGATION_ID,
    ...overrides
  };
}

function createValidator(
  options: {
    requireHumanApproval?: boolean;
    requireDelegation?: boolean;
  } = {}
) {
  const policies = createPolicyVersioning();
  const registry = createAuthorityRegistry();

  const validator = new GovernanceValidator(
    policies,
    registry,
    options
  );

  return { validator, policies, registry };
}

describe("GovernanceValidator integration", () => {
  it("authorizes a valid request with registered authority", () => {
    const { validator } = createValidator();

    const result = validator.validate(createRequest());

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
    expect(result.actorId).toBe(ACTOR_ID);
    expect(result.policyId).toBe(POLICY_ID);
    expect(result.policyVersion).toBe(POLICY_VERSION);

    expect(result.checks.every((check) => check.passed)).toBe(true);
    expect(Number.isNaN(Date.parse(result.validatedAt))).toBe(false);
  });

  it("rejects an unregistered actor", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        actorId: "UNKNOWN-ACTOR"
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "AUTHORITY_REGISTRATION"
      )?.passed
    ).toBe(false);
  });

  it("rejects an actor without the requested permission", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        operation: "financial:transfer"
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "OPERATION_AUTHORITY"
      )?.passed
    ).toBe(false);
  });

  it("rejects a request without a matching delegation ID", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        delegationId: "WRONG-DELEGATION"
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "OPERATION_AUTHORITY"
      )?.passed
    ).toBe(false);
  });

  it("rejects a request when delegation verification is false", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        delegationVerified: false
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "DELEGATION"
      )?.passed
    ).toBe(false);
  });

  it("requires human approval by default", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        humanApprovalVerified: false
      })
    );

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "HUMAN_APPROVAL"
      )?.passed
    ).toBe(false);
  });

  it("rejects an unknown policy", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        policyId: "UNKNOWN-POLICY"
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "POLICY_EXISTS"
      )?.passed
    ).toBe(false);
  });

  it("rejects a policy version that is not active", () => {
    const { validator, policies } = createValidator();

    policies.publish({
      document: {
        policyId: POLICY_ID,
        name: "Executive Operations Policy",
        version: "2.0.0",
        content: "A newer policy version."
      },
      actorId: ACTOR_ID,
      humanApprovalVerified: true,
      activate: false
    });

    const result = validator.validate(
      createRequest({
        requiredPolicyVersion: "2.0.0"
      })
    );

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "POLICY_ACTIVE"
      )?.passed
    ).toBe(false);
  });

  it("rejects an invalid actor identity", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        actorId: " "
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "ACTOR_IDENTITY"
      )?.passed
    ).toBe(false);
  });

  it("rejects an empty operation", () => {
    const { validator } = createValidator();

    const result = validator.validate(
      createRequest({
        operation: " "
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    expect(
      result.checks.find(
        (check) => check.checkId === "OPERATION_DEFINED"
      )?.passed
    ).toBe(false);
  });

  it("allows an executive governing officer without a delegation ID", () => {
    const policies = createPolicyVersioning();
    const registry = new AuthorityRegistry();

    registry.register({
      identityId: ACTOR_ID,
      displayName: "Executive Governing Officer",
      role: "EXECUTIVE_GOVERNING_OFFICER",
      permissions: [OPERATION]
    });

    const validator = new GovernanceValidator(
      policies,
      registry
    );

    const result = validator.validate(
      createRequest({
        delegationId: undefined,
        delegationVerified: false
      })
    );

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
  });

  it("allows a system service without a delegation ID", () => {
    const policies = createPolicyVersioning();
    const registry = new AuthorityRegistry();

    registry.register({
      identityId: ACTOR_ID,
      displayName: "Test System Service",
      role: "SYSTEM_SERVICE",
      permissions: [OPERATION]
    });

    const validator = new GovernanceValidator(
      policies,
      registry
    );

    const result = validator.validate(
      createRequest({
        delegationId: undefined,
        delegationVerified: false
      })
    );

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
  });

  it("disables the validator-level approval requirement when configured", () => {
    const { validator } = createValidator({
      requireHumanApproval: false
    });

    const result = validator.validate(
      createRequest({
        humanApprovalVerified: false
      })
    );

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
  });

  it("returns all nine governance checks", () => {
    const { validator } = createValidator();

    const result = validator.validate(createRequest());

    expect(result.checks.map((check) => check.checkId)).toEqual([
      "ACTOR_IDENTITY",
      "OPERATION_DEFINED",
      "POLICY_EXISTS",
      "POLICY_INTEGRITY",
      "POLICY_ACTIVE",
      "AUTHORITY_REGISTRATION",
      "OPERATION_AUTHORITY",
      "DELEGATION",
      "HUMAN_APPROVAL"
    ]);
  });

  it("records authority decisions in the registry audit chain", () => {
    const { validator, registry } = createValidator();

    validator.validate(createRequest());

    const events = registry.getAuditEvents();

    expect(events.length).toBeGreaterThan(1);
    expect(registry.verifyAuditChain()).toBe(true);
  });

  it("does not authorize an inactive authority record", () => {
    const { validator, registry } = createValidator();

    const record = registry.getByIdentity(ACTOR_ID);

    expect(record).toBeDefined();

    registry.suspend(
      record!.authorityId,
      "Integration test suspension."
    );

    const result = validator.validate(createRequest());

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);
  });
});
```
