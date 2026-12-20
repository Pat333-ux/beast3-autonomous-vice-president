```typescript
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  SuccessionRules,
  type ExecutiveStatus,
  type SuccessionAuthorization,
  type SuccessionEvaluationInput,
} from "../succession-rules.js";

describe("BEAST 3.0 Executive Succession Rules", () => {
  const rules = new SuccessionRules();

  const currentTime = "2026-12-19T12:00:00.000Z";

  function createExecutive(
    overrides: Partial<ExecutiveStatus> = {},
  ): ExecutiveStatus {
    return {
      executiveIdentity: "EXECUTIVE-001",
      availability: "UNAVAILABLE",
      verified: true,
      checkedAt: "2026-12-19T11:00:00.000Z",
      verificationExpiresAt: "2026-12-19T13:00:00.000Z",
      ...overrides,
    };
  }

  function createAuthorization(
    overrides: Partial<SuccessionAuthorization> = {},
  ): SuccessionAuthorization {
    return {
      successionId: "SUCCESSION-001",
      primaryExecutiveIdentity: "EXECUTIVE-001",
      successorIdentity: "SUCCESSOR-001",
      successorRole: "Acting Executive",
      permittedAuthorities: [
        "OPERATIONAL_REPORTING",
        "ROUTINE_ADMINISTRATION",
      ],
      prohibitedAuthorities: [
        "FINANCIAL_TRANSFER",
      ],
      status: "ACTIVE",
      effectiveFrom: "2026-12-19T10:00:00.000Z",
      effectiveUntil: "2026-12-19T14:00:00.000Z",
      authorizationReference: "HUMAN-AUTH-001",
      humanAuthorizationVerified: true,
      ...overrides,
    };
  }

  function createInput(
    overrides: Partial<SuccessionEvaluationInput> = {},
  ): SuccessionEvaluationInput {
    return {
      executiveStatus: createExecutive(),
      authorization: createAuthorization(),
      currentTime,
      ...overrides,
    };
  }

  it("maintains primary executive control when the executive is verified and available", () => {
    const result = rules.evaluate(
      createInput({
        executiveStatus: createExecutive({
          availability: "AVAILABLE",
        }),
      }),
    );

    expect(result.decision).toBe("MAINTAIN_EXECUTIVE_CONTROL");
    expect(result.reason).toBe(
      "PRIMARY_EXECUTIVE_VERIFIED_AVAILABLE",
    );
  });

  it("requires human review when executive unavailability is unknown", () => {
    const result = rules.evaluate(
      createInput({
        executiveStatus: createExecutive({
          availability: "UNKNOWN",
        }),
      }),
    );

    expect(result.decision).toBe("REQUIRE_HUMAN_REVIEW");
    expect(result.reason).toBe(
      "EXECUTIVE_UNAVAILABILITY_NOT_CONFIRMED",
    );
  });

  it("suspends automated execution when succession authorization is missing", () => {
    const result = rules.evaluate(
      createInput({
        authorization: undefined,
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "NO_SUCCESSION_AUTHORIZATION_FOUND",
    );
  });

  it("activates limited continuity with valid authorization", () => {
    const result = rules.evaluate(createInput());

    expect(result.decision).toBe("ACTIVATE_LIMITED_CONTINUITY");
    expect(result.reason).toBe(
      "VERIFIED_SUCCESSION_AUTHORIZATION_ACTIVE",
    );
    expect(result.successorIdentity).toBe("SUCCESSOR-001");
    expect(result.permittedAuthorities).toEqual([
      "OPERATIONAL_REPORTING",
      "ROUTINE_ADMINISTRATION",
    ]);
  });

  it("rejects succession authorization that has not been human verified", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          humanAuthorizationVerified: false,
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "HUMAN_SUCCESSION_AUTHORIZATION_NOT_VERIFIED",
    );
  });

  it("rejects authorization belonging to a different executive", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          primaryExecutiveIdentity: "EXECUTIVE-999",
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "PRIMARY_EXECUTIVE_IDENTITY_MISMATCH",
    );
  });

  it("rejects expired succession authorization", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          effectiveUntil: "2026-12-19T11:00:00.000Z",
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "SUCCESSION_AUTHORIZATION_OUTSIDE_VALIDITY_PERIOD",
    );
  });

  it("rejects authorization that has not reached its effective date", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          effectiveFrom: "2026-12-19T13:00:00.000Z",
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "SUCCESSION_AUTHORIZATION_OUTSIDE_VALIDITY_PERIOD",
    );
  });

  it("rejects unrestricted financial authority", () => {
    const result = rules.evaluate(
      createInput({
        requestedAuthority: "UNRESTRICTED_FINANCIAL_CONTROL",
      }),
    );

    expect(result.decision).toBe("REQUIRE_HUMAN_REVIEW");
    expect(result.reason).toBe(
      "REQUESTED_AUTHORITY_IS_PROHIBITED",
    );
  });

  it("rejects authority that was not delegated", () => {
    const result = rules.evaluate(
      createInput({
        requestedAuthority: "UNRESTRICTED_SYSTEM_CONTROL",
      }),
    );

    expect(result.decision).toBe("REQUIRE_HUMAN_REVIEW");
    expect(result.reason).toBe(
      "REQUESTED_AUTHORITY_NOT_DELEGATED",
    );
  });

  it("rejects authorization containing permanently prohibited powers", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          permittedAuthorities: [
            "OPERATIONAL_REPORTING",
            "AUDIT_DISABLEMENT",
          ],
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "SUCCESSION_CONTAINS_PROHIBITED_AUTHORITY",
    );
  });

  it("rejects authorization without permitted authorities", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          permittedAuthorities: [],
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "NO_SUCCESSION_AUTHORITIES_CONFIGURED",
    );
  });

  it("requires human review when executive availability is not verified", () => {
    const result = rules.evaluate(
      createInput({
        executiveStatus: createExecutive({
          verified: false,
        }),
      }),
    );

    expect(result.decision).toBe("REQUIRE_HUMAN_REVIEW");
    expect(result.reason).toBe(
      "EXECUTIVE_UNAVAILABILITY_NOT_CONFIRMED",
    );
  });

  it("suspends execution when executive verification has expired", () => {
    const result = rules.evaluate(
      createInput({
        executiveStatus: createExecutive({
          verificationExpiresAt: "2026-12-19T11:30:00.000Z",
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "INVALID_OR_UNVERIFIED_EXECUTIVE_STATUS",
    );
  });

  it("does not activate continuity when authorization is suspended", () => {
    const result = rules.evaluate(
      createInput({
        authorization: createAuthorization({
          status: "SUSPENDED",
        }),
      }),
    );

    expect(result.decision).toBe(
      "SUSPEND_AUTOMATED_EXECUTION",
    );
    expect(result.reason).toBe(
      "SUCCESSION_AUTHORIZATION_NOT_ACTIVE",
    );
  });
});
```
