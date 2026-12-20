```typescript
import { createServer, type Server } from "node:http";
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

import {
  authenticate,
  type AuthenticationVerifier,
} from "../../src/api/middleware/authenticate.js";

describe("BEAST 3.0 authentication integration", () => {
  let server: Server;
  let baseUrl: string;

  const verifyAccessToken = vi.fn<
    AuthenticationVerifier["verifyAccessToken"]
  >();

  beforeAll(async () => {
    const app = express();

    app.get(
      "/protected",
      authenticate({ verifier: { verifyAccessToken } }),
      (_request, response) => {
        response.status(200).json({
          status: "authenticated",
          principal: response.locals.authenticatedPrincipal,
        });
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
      throw new Error("Authentication test server failed to start.");
    }

    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  beforeEach(() => {
    verifyAccessToken.mockReset();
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

  it("rejects requests without an authorization token", async () => {
    const response = await fetch(`${baseUrl}/protected`);
    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.status).toBe("unauthorized");
    expect(body.message).toBe(
      "A valid bearer access token is required.",
    );
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it("rejects malformed bearer authorization headers", async () => {
    const response = await fetch(`${baseUrl}/protected`, {
      headers: {
        Authorization: "Basic invalid-token",
      },
    });

    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.status).toBe("unauthorized");
    expect(verifyAccessToken).not.toHaveBeenCalled();
  });

  it("accepts a verified active identity", async () => {
    verifyAccessToken.mockResolvedValue({
      actorId: "executive-001",
      identityId: "identity-001",
      active: true,
    });

    const response = await fetch(`${baseUrl}/protected`, {
      headers: {
        Authorization: "Bearer valid-test-token",
      },
    });

    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe("authenticated");
    expect(body.principal).toEqual({
      actorId: "executive-001",
      identityId: "identity-001",
      authenticated: true,
    });

    expect(verifyAccessToken).toHaveBeenCalledWith(
      "valid-test-token",
    );
  });

  it("rejects an inactive identity", async () => {
    verifyAccessToken.mockResolvedValue({
      actorId: "executive-001",
      identityId: "identity-001",
      active: false,
    });

    const response = await fetch(`${baseUrl}/protected`, {
      headers: {
        Authorization: "Bearer inactive-test-token",
      },
    });

    const body = await response.json();

    expect(response.status).toBe(401);
    expect(body.status).toBe("unauthorized");
    expect(body.message).toBe(
      "The supplied identity could not be verified.",
    );
  });

  it("returns unavailable when the identity verifier fails", async () => {
    verifyAccessToken.mockRejectedValue(
      new Error("Identity provider unavailable."),
    );

    const response = await fetch(`${baseUrl}/protected`, {
      headers: {
        Authorization: "Bearer provider-error-token",
      },
    });

    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe("authentication_unavailable");
    expect(body.message).toBe(
      "Identity verification is temporarily unavailable.",
    );
  });

  it("rejects an identity with a missing actor identifier", async () => {
    verifyAccessToken.mockResolvedValue({
      actorId: " ",
      identityId: "identity-001",
      active: true,
    });

    const response = await fetch(`${baseUrl}/protected`, {
      headers: {
        Authorization: "Bearer invalid-identity-token",
      },
    });

    expect(response.status).toBe(401);
  });
});
```
