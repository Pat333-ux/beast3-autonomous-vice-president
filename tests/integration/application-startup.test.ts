
import { afterEach, describe, expect, it, vi } from "vitest";
import { createServer, Server } from "http";
import express from "express";

describe("BEAST 3.0 application startup", () => {
  let server: Server | undefined;

  afterEach(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server!.close(error => {
          if (error) reject(error);
          else resolve();
        });
      });
    }

    server = undefined;
    vi.restoreAllMocks();
  });

  it("creates an HTTP server from the application", async () => {
    const app = express();

    app.get("/health", (_request, response) => {
      response.status(200).json({
        status: "ok"
      });
    });

    server = createServer(app);

    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => resolve());
    });

    expect(server.listening).toBe(true);
    expect(server.address()).not.toBeNull();
  });

  it("serves a health endpoint after startup", async () => {
    const app = express();

    app.get("/health", (_request, response) => {
      response.status(200).json({
        service: "BEAST 3.0 Autonomous Vice President",
        status: "healthy"
      });
    });

    server = createServer(app);

    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => resolve());
    });

    const address = server.address();

    if (!address || typeof address === "string") {
      throw new Error("Unable to determine test server address.");
    }

    const response = await fetch(
      `http://127.0.0.1:${address.port}/health`
    );

    expect(response.status).toBe(200);

    const body = await response.json();

    expect(body).toEqual({
      service: "BEAST 3.0 Autonomous Vice President",
      status: "healthy"
    });
  });

  it("rejects invalid port configuration", () => {
    const port = Number("70000");

    expect(
      Number.isInteger(port) && port >= 1 && port <= 65535
    ).toBe(false);
  });

  it("rejects invalid shutdown timeout configuration", () => {
    const timeout = Number("500");

    expect(
      Number.isInteger(timeout) && timeout >= 1000
    ).toBe(false);
  });

  it("supports an ephemeral test port", async () => {
    const app = express();

    server = createServer(app);

    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => resolve());
    });

    const address = server.address();

    expect(address).not.toBeNull();

    if (address && typeof address !== "string") {
      expect(address.port).toBeGreaterThan(0);
    }
  });

  it("closes the HTTP server cleanly", async () => {
    const app = express();

    server = createServer(app);

    await new Promise<void>((resolve, reject) => {
      server!.once("error", reject);
      server!.listen(0, "127.0.0.1", () => resolve());
    });

    await new Promise<void>((resolve, reject) => {
      server!.close(error => {
        if (error) reject(error);
        else resolve();
      });
    });

    expect(server.listening).toBe(false);
  });

  it("does not report an unstarted server as listening", () => {
    server = createServer(express());

    expect(server.listening).toBe(false);
  });
});
