```ts
import { describe, expect, it } from "vitest";

import {
  DeterministicPolicyEngine,
  type PolicyContext,
  type PolicyRule
} from "../deterministic-policy-engine.js";

function createContext(
  overrides: Partial<PolicyContext> = {}
): PolicyContext {
  return {
    requestId: "request-001",
    operation: "REPORT_GENERATION",
    requesterIdentity: "executive-test-user",
    requestedAt: "2026-12-19T12:00:00.000Z",
    riskLevel: "LOW",
    ...overrides
  };
}

function createRule(
  overrides: Partial<PolicyRule> = {}
): PolicyRule {
  return {
    ruleId: "RULE-ALLOW-REPORT",
    description: "Allow report generation.",
    operations: ["REPORT_GENERATION"],
    decision: "ALLOW",
    priority: 100,
    enabled: true,
    ...overrides
  };
}

describe("DeterministicPolicyEngine integration", () => {
  it("uses the configured policy version", () => {
    const engine = new DeterministicPolicyEngine({
      policyVersion: "2.4.0"
    });

    expect(engine.getPolicyVersion()).toBe("2.4.0");
  });

  it("uses version 1.0.0 when no version is configured", () => {
    const engine = new DeterministicPolicyEngine();

    expect(engine.getPolicyVersion()).toBe("1.0.0");
  });

  it("allows an operation with an explicit matching rule", () => {
    const engine = new DeterministicPolicyEngine({
      policyVersion: "2.0.0",
      rules: [createRule()]
    });

    const result = engine.evaluate(createContext());

    expect(result.decision).toBe("ALLOW");
    expect(result.approved).toBe(true);
    expect(result.matchedRule).toBe("RULE-ALLOW-REPORT");
    expect(result.requestId).toBe("request-001");
    expect(result.policyVersion).toBe("2.0.0");
    expect(result.reason).toBe("Allow report generation.");
    expect(Number.isNaN(Date.parse(result.evaluatedAt))).toBe(false);
  });

  it("denies operations when no explicit rule matches", () => {
    const engine = new DeterministicPolicyEngine();

    const result = engine.evaluate(createContext());

    expect(result.decision).toBe("DENY");
    expect(result.approved).toBe(false);
    expect(result.reason).toBe(
      "NO_EXPLICIT_POLICY_RULE_MATCHED_DEFAULT_DENY"
    );
  });

  it("requires human approval for restricted financial operations", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [
        createRule({
          operations: ["FINANCIAL_TRANSFER"]
        })
      ]
    });

    const result = engine.evaluate(
      createContext({
        operation: "FINANCIAL_TRANSFER"
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
    expect(result.reason).toBe(
      "RESTRICTED_OPERATION_REQUIRES_VERIFIED_HUMAN_AUTHORIZATION"
    );
  });

  it("requires human approval for legal commitments", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        involvesLegalCommitment: true
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
  });

  it("requires human approval for governance changes", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        involvesGovernanceChange: true
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
  });

  it("requires human approval for security changes", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        involvesSecurityChange: true
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
  });

  it("requires human approval for sensitive data operations", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        involvesSensitiveData: true
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
  });

  it("blocks critical-risk operations", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        riskLevel: "CRITICAL"
      })
    );

    expect(result.decision).toBe("DENY");
    expect(result.approved).toBe(false);
    expect(result.reason).toBe(
      "CRITICAL_RISK_OPERATIONS_ARE_BLOCKED"
    );
  });

  it("requires human approval for high-risk operations", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        riskLevel: "HIGH"
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
    expect(result.reason).toBe(
      "HIGH_RISK_OPERATION_REQUIRES_HUMAN_APPROVAL"
    );
  });

  it("denies an invalid request context", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const result = engine.evaluate(
      createContext({
        requestedAt: "not-a-date"
      })
    );

    expect(result.decision).toBe("DENY");
    expect(result.approved).toBe(false);
    expect(result.reason).toBe("INVALID_POLICY_CONTEXT");
  });

  it("denies a request with an empty requester identity", () => {
    const engine = new DeterministicPolicyEngine();

    const result = engine.evaluate(
      createContext({
        requesterIdentity: " "
      })
    );

    expect(result.decision).toBe("DENY");
    expect(result.reason).toBe("INVALID_POLICY_CONTEXT");
  });

  it("selects the highest-priority matching rule", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [
        createRule({
          ruleId: "LOW-PRIORITY",
          description: "Lower priority rule.",
          decision: "DENY",
          priority: 10
        }),
        createRule({
          ruleId: "HIGH-PRIORITY",
          description: "Higher priority rule.",
          decision: "ALLOW",
          priority: 100
        })
      ]
    });

    const result = engine.evaluate(createContext());

    expect(result.decision).toBe("ALLOW");
    expect(result.matchedRule).toBe("HIGH-PRIORITY");
  });

  it("ignores disabled rules", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [
        createRule({
          enabled: false
        })
      ]
    });

    const result = engine.evaluate(createContext());

    expect(result.decision).toBe("DENY");
    expect(result.matchedRule).toBeUndefined();
  });

  it("evaluates rule risk-level conditions", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [
        createRule({
          conditions: {
            riskLevel: ["LOW"]
          }
        })
      ]
    });

    const lowRiskResult = engine.evaluate(
      createContext({ riskLevel: "LOW" })
    );

    const mediumRiskResult = engine.evaluate(
      createContext({
        requestId: "request-002",
        riskLevel: "MEDIUM"
      })
    );

    expect(lowRiskResult.decision).toBe("ALLOW");
    expect(mediumRiskResult.decision).toBe("DENY");
  });

  it("evaluates boolean rule conditions", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [
        createRule({
          conditions: {
            involvesSensitiveData: false
          }
        })
      ]
    });

    const ordinaryResult = engine.evaluate(createContext());

    const sensitiveResult = engine.evaluate(
      createContext({
        requestId: "request-003",
        involvesSensitiveData: true
      })
    );

    expect(ordinaryResult.decision).toBe("ALLOW");
    expect(sensitiveResult.decision).toBe(
      "HUMAN_APPROVAL_REQUIRED"
    );
  });

  it("adds a new policy rule", () => {
    const engine = new DeterministicPolicyEngine();

    engine.addRule(createRule());

    expect(engine.listRules()).toHaveLength(1);

    const result = engine.evaluate(createContext());

    expect(result.decision).toBe("ALLOW");
    expect(result.matchedRule).toBe("RULE-ALLOW-REPORT");
  });

  it("rejects a rule with an empty rule ID", () => {
    const engine = new DeterministicPolicyEngine();

    expect(() =>
      engine.addRule(
        createRule({
          ruleId: " "
        })
      )
    ).toThrow("Policy rule ID is required.");
  });

  it("rejects a rule without operations", () => {
    const engine = new DeterministicPolicyEngine();

    expect(() =>
      engine.addRule(
        createRule({
          operations: []
        })
      )
    ).toThrow(
      "Policy rule must specify at least one operation."
    );
  });

  it("rejects duplicate rule IDs", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    expect(() =>
      engine.addRule(createRule())
    ).toThrow(
      "Policy rule already exists: RULE-ALLOW-REPORT"
    );
  });

  it("removes an existing rule", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    expect(engine.removeRule("RULE-ALLOW-REPORT")).toBe(true);
    expect(engine.listRules()).toHaveLength(0);

    const result = engine.evaluate(createContext());

    expect(result.decision).toBe("DENY");
  });

  it("returns false when removing an unknown rule", () => {
    const engine = new DeterministicPolicyEngine();

    expect(engine.removeRule("UNKNOWN-RULE")).toBe(false);
  });

  it("returns defensive copies of its rule list", () => {
    const engine = new DeterministicPolicyEngine({
      rules: [createRule()]
    });

    const listedRules = engine.listRules();

    listedRules[0].operations.push("UNAUTHORIZED_OPERATION");

    expect(engine.listRules()[0].operations).toEqual([
      "REPORT_GENERATION"
    ]);
  });

  it("does not approve decisions that require human review", () => {
    const engine = new DeterministicPolicyEngine();

    const result = engine.evaluate(
      createContext({
        requiresHumanApproval: true
      })
    );

    expect(result.decision).toBe("HUMAN_APPROVAL_REQUIRED");
    expect(result.approved).toBe(false);
  });
});
```
