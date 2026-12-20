```typescript
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  ApprovalRules,
  type ApprovalRequest,
  type ApprovalRule,
} from "../approval-rules.js";

describe("BEAST 3.0 Executive Approval Rules", () => {
  const automaticRule: ApprovalRule = {
    ruleId: "RULE-LOW-RISK-001",
    description: "Permit approved low-risk routine operations.",
    operations: ["GENERATE_OPERATIONAL_REPORT"],
    approvalType: "AUTOMATIC",
    minimumRiskLevel: "LOW",
    enabled: true,
  };

  function createRequest(
    overrides: Partial<ApprovalRequest> = {},
  ): ApprovalRequest {
    return {
      requestId: "REQUEST-001",
      operation: "GENERATE_OPERATIONAL_REPORT",
      requesterIdentity: "EXECUTIVE-TEST-001",
      riskLevel: "LOW",
      delegationVerified: true,
      identityVerified: true,
      involvesMoney: false,
      involvesSensitiveData: false,
      involvesLegalCommitment: false,
      involvesGovernanceChange: false,
      involvesSecurityChange: false,
      requestedAt: new Date().toISOString(),
      ...overrides,
    };
  }

  it("automatically approves an eligible low-risk operation", () => {
    const rules = new ApprovalRules([automaticRule]);

    const result = rules.evaluate(createRequest());

    expect(result.approvalType).toBe("AUTOMATIC");
    expect(result.mayProceed).toBe(true);
    expect(result.matchedRule).toBe(automaticRule.ruleId);
  });

  it("requires human approval when delegation is not verified", () => {
    const rules = new ApprovalRules([automaticRule]);

    const result = rules.evaluate(
      createRequest({ delegationVerified: false }),
    );

    expect(result.approvalType).toBe("HUMAN");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe("VERIFIED_DELEGATION_REQUIRED");
  });

  it("denies requests from an unverified identity", () => {
    const rules = new ApprovalRules([automaticRule]);

    const result = rules.evaluate(
      createRequest({ identityVerified: false }),
    );

    expect(result.approvalType).toBe("DENIED");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe(
      "REQUESTER_IDENTITY_NOT_VERIFIED",
    );
  });

  it("requires human approval for sensitive operations", () => {
    const rules = new ApprovalRules([automaticRule]);

    const result = rules.evaluate(
      createRequest({ involvesSensitiveData: true }),
    );

    expect(result.approvalType).toBe("HUMAN");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe(
      "SENSITIVE_OPERATION_REQUIRES_HUMAN_APPROVAL",
    );
  });

  it("requires human approval for high-risk operations", () => {
    const rules = new ApprovalRules([automaticRule]);

    const result = rules.evaluate(
      createRequest({ riskLevel: "HIGH" }),
    );

    expect(result.approvalType).toBe("HUMAN");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe(
      "HIGH_RISK_OPERATION_REQUIRES_HUMAN_APPROVAL",
    );
  });

  it("denies critical-risk operations", () => {
    const rules = new ApprovalRules([automaticRule]);

    const result = rules.evaluate(
      createRequest({ riskLevel: "CRITICAL" }),
    );

    expect(result.approvalType).toBe("DENIED");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe(
      "CRITICAL_RISK_OPERATION_BLOCKED",
    );
  });

  it("denies operations when no approval rule matches", () => {
    const rules = new ApprovalRules([]);

    const result = rules.evaluate(createRequest());

    expect(result.approvalType).toBe("DENIED");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe(
      "NO_APPROVAL_RULE_MATCHED_DEFAULT_DENY",
    );
  });

  it("denies prohibited financial operations", () => {
    const rules = new ApprovalRules([]);

    const result = rules.evaluate(
      createRequest({
        operation: "UNAUTHORIZED_FINANCIAL_TRANSFER",
      }),
    );

    expect(result.approvalType).toBe("DENIED");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe("OPERATION_IS_PROHIBITED");
  });

  it("requires two human approvals for dual-control operations", () => {
    const dualControlRule: ApprovalRule = {
      ruleId: "RULE-DUAL-001",
      description: "Require two authorized human approvals.",
      operations: ["SENSITIVE_OPERATION"],
      approvalType: "DUAL_CONTROL",
      enabled: true,
    };

    const rules = new ApprovalRules([dualControlRule]);

    const result = rules.evaluate(
      createRequest({
        operation: "SENSITIVE_OPERATION",
      }),
    );

    expect(result.approvalType).toBe("DUAL_CONTROL");
    expect(result.mayProceed).toBe(false);
    expect(result.reason).toBe(
      "TWO_AUTHORIZED_HUMAN_APPROVALS_REQUIRED",
    );
  });

  it("rejects duplicate approval rule identifiers", () => {
    const rules = new ApprovalRules([automaticRule]);

    expect(() => rules.addRule(automaticRule)).toThrow(
      "Approval rule already exists",
    );
  });
});
```
