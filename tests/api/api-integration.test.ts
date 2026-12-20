```typescript
import { createServer, type Server } from "node:http";

import type { AddressInfo } from "node:net";

import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import { createApp } from "../../src/api/server.js";

describe("BEAST 3.0 API integration", () => {
  let server: Server;
  let baseUrl: string;

  const allowedOrigin = "https://beast3.example.org";

  beforeAll(async () => {
    const app = createApp(undefined, {
      port: 0,
      host: "127.0.0.1",
      environment: "test",
      corsOrigins: [allowedOrigin],
    });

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
      throw new Error("Test API server did not bind to a TCP port.");
    }

    baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;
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

  it("returns a healthy response from the health endpoint", async () => {
    const response = await fetch(`${baseUrl}/health`);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.status).toBe("healthy");
    expect(body.service).toBe(
      "beast3-autonomous-vice-president",
    );
    expect(body.environment).toBe("test");
    expect(typeof body.timestamp).toBe("string");
  });

  it("returns not-ready when application services are not registered", async () => {
    const response = await fetch(`${baseUrl}/ready`);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.status).toBe("not_ready");
    expect(body.reason).toBe(
      "Required application services are not registered.",
    );
  });

  it("returns a JSON 404 response for an unknown route", async () => {
    const response = await fetch(
      `${baseUrl}/this-route-does-not-exist`,
    );
    const body = await response.json();

    expect(response.status).toBe(404);
    expect(body.status).toBe("not_found");
    expect(body.message).toBe(
      "The requested API route does not exist.",
    );
  });

  it("allows preflight requests from configured origins", async () => {
    const response = await fetch(`${baseUrl}/health`, {
      method: "OPTIONS",
      headers: {
        Origin: allowedOrigin,
        "Access-Control-Request-Method": "GET",
      },
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin"))
      .toBe(allowedOrigin);
  });

  it("rejects preflight requests from unconfigured origins", async () => {
    const response = await fetch(`${baseUrl}/health`, {
      method: "OPTIONS",
      headers: {
        Origin: "https://untrusted.example.com",
        "Access-Control-Request-Method": "GET",
      },
    });

    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.status).toBe("forbidden");
    expect(body.message).toBe("Origin is not permitted.");
  });
});
```
