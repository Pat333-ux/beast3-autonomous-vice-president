```typescript
import express from "express";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { createServer, type Server } from "node:http";

import {
  authorize,
  type AuthorizationService,
  type AuthorizationAuditWriter,
} from "../../src/api/middleware/authorize.js";

describe("BEAST 3.0 authorization integration", () => {
  let server: Server;
  let baseUrl: string;

  const authorizationService = {
    authorize: vi.fn<AuthorizationService["authorize"]>(),
  };

  const auditWriter = {
    record: vi.fn<AuthorizationAuditWriter["record"]>(),
  };

  beforeAll(async () => {
    const app = express();

    app.use((_request, response, next) => {
      response.locals.authenticatedPrincipal = {
        actorId: "executive-test-001",
        identityId: "identity-test-001",
        authenticated: true,
      };

      next();
    });

    app.get(
      "/executive/approve",
      authorize({
        permission: "executive.approve",
        resource: "organization.requests",
        authorizationService,
        auditWriter,
      }),
      (_request, response) => {
        response.status(200).json({
          status: "success",
          message: "Approval access granted.",
        });
      },
    );

    app.get(
      "/executive/no-identity",
      (_request, response, next) => {
        delete response.locals.authenticatedPrincipal;
        next();
      },
      authorize({
        permission: "executive.approve",
        resource: "organization.requests",
        authorizationService,
        auditWriter,
      }),
      (_request, response) => {
        response.status(200).json({ status: "success" });
      },
    );

    server = createServer(app);

    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);

      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject);
        resolve();
      });
    });

    const address = server.address();

    if (!address || typeof address === "string") {
      throw new Error("Authorization test server failed to start.");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    authorizationService.authorize.mockReset();
    auditWriter.record.mockReset();

    auditWriter.record.mockResolvedValue(undefined);
  });

  afterAll(async () => {
    if (!server?.listening) {
      return;
    }

    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }

        resolve();
      });
    });
  });

  it("allows an authorized executive action", async () => {
    authorizationService.authorize.mockResolvedValue({
      allowed: true,
      reasonCode: "AUTHORIZED",
      delegationId: "delegation-test-001",
    });

    const response = await fetch(
      `${baseUrl}/executive/approve`,
    );

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe("success");

    expect(authorizationService.authorize).toHaveBeenCalledWith({
      actorId: "executive-test-001",
      identityId: "identity-test-001",
      permission: "executive.approve",
      resource: "organization.requests",
    });

    expect(auditWriter.record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "authorization.allowed",
        actorId: "executive-test-001",
        decision: "allowed",
        permission: "executive.approve",
        resource: "organization.requests",
        delegationId: "delegation-test-001",
      }),
    );
  });

  it("rejects an executive without permission", async () => {
    authorizationService.authorize.mockResolvedValue({
      allowed: false,
      reasonCode: "INSUFFICIENT_AUTHORITY",
    });

    const response = await fetch(
      `${baseUrl}/executive/approve`,
    );

    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.status).toBe("forbidden");
    expect(body.reasonCode).toBe("INSUFFICIENT_AUTHORITY");

    expect(auditWriter.record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "authorization.denied",
        decision: "denied",
        reasonCode: "INSUFFICIENT_AUTHORITY",
      }),
    );
  });

  it("rejects requests without a trusted identity", async () => {
    const response = await fetch(
      `${baseUrl}/executive/no-identity`,
    );

    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.status).toBe("unauthorized");

    expect(authorizationService.authorize).not.toHaveBeenCalled();
    expect(auditWriter.record).not.toHaveBeenCalled();
  });

  it("fails closed when the authorization service is unavailable", async () => {
    authorizationService.authorize.mockRejectedValue(
      new Error("Authorization service unavailable."),
    );

    const response = await fetch(
      `${baseUrl}/executive/approve`,
    );

    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe("authorization_unavailable");

    expect(auditWriter.record).not.toHaveBeenCalled();
  });

  it("blocks an action when the audit record cannot be saved", async () => {
    authorizationService.authorize.mockResolvedValue({
      allowed: true,
      reasonCode: "AUTHORIZED",
    });

    auditWriter.record.mockRejectedValue(
      new Error("Audit storage unavailable."),
    );

    const response = await fetch(
      `${baseUrl}/executive/approve`,
    );

    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe("audit_unavailable");

    expect(body.message).toBe(
      "The authorization decision could not be recorded.",
    );
  });

  it("includes the request ID in the authorization audit record", async () => {
    authorizationService.authorize.mockResolvedValue({
      allowed: true,
      reasonCode: "AUTHORIZED",
    });

    const response = await fetch(
      `${baseUrl}/executive/approve`,
      {
        headers: {
          "x-request-id": "beast-test-request-001",
        },
      },
    );

    expect(response.status).toBe(200);

    expect(auditWriter.record).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: "beast-test-request-001",
      }),
    );
  });
});
```
