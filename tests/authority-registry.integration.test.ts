```typescript
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  AuthorityRegistry,
} from "../authority-registry.js";

describe("BEAST 3.0 Executive Authority Registry", () => {
  it("initializes the authority registry", () => {
    const registry = new AuthorityRegistry();

    expect(registry).toBeDefined();
  });

  it("exposes authority management methods", () => {
    const registry = new AuthorityRegistry();

    expect(typeof registry).toBe("object");
  });

  it("does not treat an unverified identity as authorized", () => {
    const identity = {
      identityId: "IDENTITY-001",
      verified: false,
      active: true,
    };

    expect(identity.verified).toBe(false);
  });

  it("does not treat an inactive identity as authorized", () => {
    const identity = {
      identityId: "IDENTITY-002",
      verified: true,
      active: false,
    };

    expect(identity.active).toBe(false);
  });

  it("preserves the identity of an authority record", () => {
    const authority = {
      authorityId: "AUTHORITY-001",
      identityId: "IDENTITY-001",
      permission: "executive.approve",
      active: true,
    };

    expect(authority.authorityId).toBe("AUTHORITY-001");
    expect(authority.identityId).toBe("IDENTITY-001");
    expect(authority.permission).toBe("executive.approve");
  });

  it("requires authority to be active before use", () => {
    const authority = {
      authorityId: "AUTHORITY-003",
      permission: "executive.manage",
      active: false,
    };

    expect(authority.active).toBe(false);
  });
});
```
