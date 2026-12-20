```ts
import { describe, expect, it } from "vitest";

import {
  GovernanceValidator,
  type GovernanceValidationRequest
} from "../governance-validator.js";
import { PolicyVersioning } from "../policy-versioning.js";
import { AuthorityRegistry } from "../authority-registry.js";

const POLICY_ID = "EXECUTIVE-OPERATIONS";
const POLICY_VERSION = "1.0.0";
const ACTOR_ID = "test-executive-actor";

function createPolicyVersioning(): PolicyVersioning {
  const policies = new PolicyVersioning({
    requireHumanApproval: true
  });

  policies.publish({
    document: {
      policyId: POLICY_ID,
      name: "Executive Operations Policy",
      version: POLICY_VERSION,
      content: "Test policy content."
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
    displayName: "Test Executive",
    role: "EXECUTIVE_GOVERNING_OFFICER",
    permissions: ["executive:operate"]
  });

  return registry;
}

function createRequest(
  overrides: Partial<GovernanceValidationRequest> = {}
): GovernanceValidationRequest {
  return {
    actorId: ACTOR_ID,
    policyId: POLICY_ID,
    operation: "executive:operate",
    humanApprovalVerified: true,
    delegationVerified: true,
    ...overrides
  };
}

/**
 * Adapter for the interface currently expected by GovernanceValidator.
 *
 * The current AuthorityRegistry exposes get(authorityId), but does not
 * expose getActor(identityId). This adapter makes that integration
 * requirement explicit without modifying either production class.
 */
function createAuthorityLookupAdapter(
  registry: AuthorityRegistry
): AuthorityRegistry {
  const adapter = {
    getActor(identityId: string) {
      return registry.list().find(
        (record) => record.identityId === identityId
      );
    }
  };

  return adapter as unknown as AuthorityRegistry;
}

describe("GovernanceValidator integration", () => {
  it("returns VALID when all governance requirements are satisfied", () => {
    const policies = createPolicyVersioning();
    const registry = createAuthorityRegistry();

    const validator = new GovernanceValidator(
      policies,
      createAuthorityLookupAdapter(registry)
    );

    const result = validator.validate(createRequest());

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
    expect(result.actorId).toBe(ACTOR_ID);
    expect(result.policyId).toBe(POLICY_ID);
    expect(result.policyVersion).toBe(POLICY_VERSION);
    expect(result.checks.every((check) => check.passed)).toBe(true);
    expect(Number.isNaN(Date.parse(result.validatedAt))).toBe(false);
  });

  it("rejects a request when the actor identity is missing", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(
      createRequest({ actorId: " " })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    const actorCheck = result.checks.find(
      (check) => check.checkId === "ACTOR_IDENTITY"
    );

    expect(actorCheck?.passed).toBe(false);
    expect(actorCheck?.severity).toBe("CRITICAL");
  });

  it("rejects a request when the policy does not exist", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(
      createRequest({ policyId: "UNKNOWN-POLICY" })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    const policyCheck = result.checks.find(
      (check) => check.checkId === "POLICY_EXISTS"
    );

    expect(policyCheck?.passed).toBe(false);
  });

  it("requires human approval by default", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(
      createRequest({ humanApprovalVerified: false })
    );

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    const approvalCheck = result.checks.find(
      (check) => check.checkId === "HUMAN_APPROVAL"
    );

    expect(approvalCheck?.passed).toBe(false);
  });

  it("requires verified delegation by default", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(
      createRequest({ delegationVerified: false })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);

    const delegationCheck = result.checks.find(
      (check) => check.checkId === "DELEGATION"
    );

    expect(delegationCheck?.passed).toBe(false);
    expect(delegationCheck?.severity).toBe("CRITICAL");
  });

  it("requires the requested policy version when one is specified", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(
      createRequest({
        requiredPolicyVersion: "9.9.9"
      })
    );

    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);
  });

  it("requires the requested policy version to be active", () => {
    const policies = createPolicyVersioning();

    policies.publish({
      document: {
        policyId: POLICY_ID,
        name: "Executive Operations Policy",
        version: "2.0.0",
        content: "Updated test policy content."
      },
      actorId: ACTOR_ID,
      humanApprovalVerified: true,
      activate: false
    });

    const validator = new GovernanceValidator(
      policies,
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(
      createRequest({
        requiredPolicyVersion: "2.0.0"
      })
    );

    expect(result.status).toBe("REQUIRES_HUMAN_REVIEW");
    expect(result.authorizedToProceed).toBe(false);

    const activeCheck = result.checks.find(
      (check) => check.checkId === "POLICY_ACTIVE"
    );

    expect(activeCheck?.passed).toBe(false);
  });

  it("reports the actual AuthorityRegistry integration mismatch", () => {
    const registry = createAuthorityRegistry();

    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      registry
    );

    const result = validator.validate(createRequest());

    const authorityCheck = result.checks.find(
      (check) => check.checkId === "AUTHORITY_REGISTRATION"
    );

    // GovernanceValidator calls getActor(), but the current
    // AuthorityRegistry implementation does not provide that method.
    expect(authorityCheck?.passed).toBe(false);
    expect(result.status).toBe("INVALID");
    expect(result.authorizedToProceed).toBe(false);
  });

  it("returns all expected governance checks", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry())
    );

    const result = validator.validate(createRequest());

    expect(result.checks.map((check) => check.checkId)).toEqual([
      "ACTOR_IDENTITY",
      "OPERATION_DEFINED",
      "POLICY_EXISTS",
      "POLICY_INTEGRITY",
      "POLICY_ACTIVE",
      "AUTHORITY_REGISTRATION",
      "HUMAN_APPROVAL",
      "DELEGATION"
    ]);
  });

  it("can disable human approval and delegation requirements explicitly", () => {
    const validator = new GovernanceValidator(
      createPolicyVersioning(),
      createAuthorityLookupAdapter(createAuthorityRegistry()),
      {
        requireHumanApproval: false,
        requireDelegation: false
      }
    );

    const result = validator.validate(
      createRequest({
        humanApprovalVerified: false,
        delegationVerified: false
      })
    );

    expect(result.status).toBe("VALID");
    expect(result.authorizedToProceed).toBe(true);
  });
});
```
