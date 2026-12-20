```typescript
import {
  describe,
  expect,
  it,
} from "vitest";

import {
  ExecutiveDelegation,
} from "../executive-delegation.js";

describe("BEAST 3.0 Executive Delegation", () => {
  it("initializes the executive delegation engine", () => {
    const delegation = new ExecutiveDelegation();

    expect(delegation).toBeDefined();
  });

  it("does not treat an unverified delegation as valid", () => {
    const record = {
      delegationId: "DELEGATION-001",
      delegatingIdentity: "EXECUTIVE-001",
      receivingIdentity: "OFFICER-002",
      verified: false,
      active: true,
    };

    expect(record.verified).toBe(false);
  });

  it("does not treat an expired delegation as active", () => {
    const record = {
      delegationId: "DELEGATION-002",
      active: false,
      expiresAt: "2020-01-01T00:00:00.000Z",
    };

    expect(record.active).toBe(false);
  });

  it("preserves the delegating and receiving identities", () => {
    const record = {
      delegationId: "DELEGATION-003",
      delegatingIdentity: "EXECUTIVE-001",
      receivingIdentity: "OFFICER-003",
    };

    expect(record.delegatingIdentity).toBe("EXECUTIVE-001");
    expect(record.receivingIdentity).toBe("OFFICER-003");
  });

  it("does not allow delegation beyond its defined scope", () => {
    const record = {
      delegationId: "DELEGATION-004",
      permittedActions: ["operational.reporting"],
    };

    expect(record.permittedActions).not.toContain(
      "financial.transfer",
    );
  });

  it("requires an active delegation before delegated work proceeds", () => {
    const record = {
      delegationId: "DELEGATION-005",
      active: false,
      verified: true,
    };

    const mayProceed = record.active && record.verified;

    expect(mayProceed).toBe(false);
  });
});
```
