
import {
  NextFunction,
  Request,
  Response,
} from "express";
import { createHash } from "node:crypto";

export interface RateLimitPolicy {
  windowMs: number;
  maximumRequests: number;
  blockDurationMs: number;
}

export interface RateLimitEntry {
  requestCount: number;
  windowStartedAt: number;
  blockedUntil: number;
  lastRequestAt: number;
}

export interface RateLimitConfiguration {
  defaultPolicy: RateLimitPolicy;
  authenticationPolicy: RateLimitPolicy;
  administrativePolicy: RateLimitPolicy;
  cleanupIntervalMs?: number;
  maximumTrackedClients?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  limit: number;
  resetAt: number;
}

const DEFAULT_CONFIGURATION: RateLimitConfiguration = {
  defaultPolicy: {
    windowMs: 60_000,
    maximumRequests: 100,
    blockDurationMs: 60_000,
  },
  authenticationPolicy: {
    windowMs: 60_000,
    maximumRequests: 10,
    blockDurationMs: 300_000,
  },
  administrativePolicy: {
    windowMs: 60_000,
    maximumRequests: 30,
    blockDurationMs: 120_000,
  },
  cleanupIntervalMs: 300_000,
  maximumTrackedClients: 50_000,
};

export class RateLimiter {
  private readonly entries = new Map<string, RateLimitEntry>();
  private readonly configuration: RateLimitConfiguration;

  constructor(
    configuration: RateLimitConfiguration = DEFAULT_CONFIGURATION
  ) {
    this.validateConfiguration(configuration);
    this.configuration = configuration;
  }

  consume(
    clientIdentifier: string,
    policy: RateLimitPolicy,
    now = Date.now()
  ): RateLimitResult {
    if (!clientIdentifier.trim()) {
      throw new Error("Rate-limit client identifier is required.");
    }

    this.validatePolicy(policy);

    const key = this.hashIdentifier(clientIdentifier);
    const existing = this.entries.get(key);

    if (existing && existing.blockedUntil > now) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(
          (existing.blockedUntil - now) / 1000
        ),
        limit: policy.maximumRequests,
        resetAt: existing.blockedUntil,
      };
    }

    if (
      !existing ||
      now - existing.windowStartedAt >= policy.windowMs ||
      now < existing.windowStartedAt
    ) {
      const entry: RateLimitEntry = {
        requestCount: 1,
        windowStartedAt: now,
        blockedUntil: 0,
        lastRequestAt: now,
      };

      this.entries.set(key, entry);

      return {
        allowed: true,
        remaining: Math.max(0, policy.maximumRequests - 1),
        retryAfterSeconds: 0,
        limit: policy.maximumRequests,
        resetAt: now + policy.windowMs,
      };
    }

    existing.lastRequestAt = now;
    existing.requestCount += 1;

    if (existing.requestCount > policy.maximumRequests) {
      existing.blockedUntil = now + policy.blockDurationMs;

      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.ceil(
          policy.blockDurationMs / 1000
        ),
        limit: policy.maximumRequests,
        resetAt: existing.blockedUntil,
      };
    }

    return {
      allowed: true,
      remaining: Math.max(
        0,
        policy.maximumRequests - existing.requestCount
      ),
      retryAfterSeconds: 0,
      limit: policy.maximumRequests,
      resetAt: existing.windowStartedAt + policy.windowMs,
    };
  }

  cleanup(now = Date.now()): number {
    let removed = 0;

    for (const [key, entry] of this.entries.entries()) {
      const expiredWindow =
        now - entry.windowStartedAt >
        this.configuration.defaultPolicy.windowMs * 2;

      const expiredBlock = entry.blockedUntil > 0 &&
        entry.blockedUntil <= now;

      if (expiredWindow || expiredBlock) {
        this.entries.delete(key);
        removed += 1;
      }
    }

    return removed;
  }

  getTrackedClientCount(): number {
    return this.entries.size;
  }

  getPolicy(
    category: "DEFAULT" | "AUTHENTICATION" | "ADMINISTRATIVE"
  ): RateLimitPolicy {
    const policy =
      category === "AUTHENTICATION"
        ? this.configuration.authenticationPolicy
        : category === "ADMINISTRATIVE"
          ? this.configuration.administrativePolicy
          : this.configuration.defaultPolicy;

    return { ...policy };
  }

  private hashIdentifier(identifier: string): string {
    return createHash("sha256")
      .update(identifier)
      .digest("hex");
  }

  private validatePolicy(policy: RateLimitPolicy): void {
    if (
      !Number.isSafeInteger(policy.windowMs) ||
      policy.windowMs < 1000 ||
      !Number.isSafeInteger(policy.maximumRequests) ||
      policy.maximumRequests < 1 ||
      !Number.isSafeInteger(policy.blockDurationMs) ||
      policy.blockDurationMs < 1000
    ) {
      throw new Error("Invalid rate-limit policy.");
    }
  }

  private validateConfiguration(
    configuration: RateLimitConfiguration
  ): void {
    if (
      !configuration ||
      !configuration.defaultPolicy ||
      !configuration.authenticationPolicy ||
      !configuration.administrativePolicy
    ) {
      throw new Error("Incomplete rate-limit configuration.");
    }

    this.validatePolicy(configuration.defaultPolicy);
    this.validatePolicy(configuration.authenticationPolicy);
    this.validatePolicy(configuration.administrativePolicy);

    if (
      configuration.maximumTrackedClients !== undefined &&
      (
        !Number.isSafeInteger(configuration.maximumTrackedClients) ||
        configuration.maximumTrackedClients < 100
      )
    ) {
      throw new Error("Invalid maximum tracked-client count.");
    }
  }
}

export function createRateLimitMiddleware(
  limiter: RateLimiter,
  category: "DEFAULT" | "AUTHENTICATION" | "ADMINISTRATIVE" = "DEFAULT"
) {
  return (
    request: Request,
    response: Response,
    next: NextFunction
  ): void => {
    const identity = request.authenticatedIdentity?.actorId;

    // Unauthenticated clients are identified using the connection
    // address. Trust proxy only when the deployment proxy is controlled.
    const clientIdentifier =
      identity ?? request.ip ?? "UNKNOWN_CLIENT";

    const policy = limiter.getPolicy(category);

    try {
      const result = limiter.consume(
        clientIdentifier,
        policy
      );

      response.setHeader("RateLimit-Limit", result.limit);
      response.setHeader("RateLimit-Remaining", result.remaining);
      response.setHeader(
        "RateLimit-Reset",
        Math.ceil(result.resetAt / 1000)
      );

      if (!result.allowed) {
        response.setHeader(
          "Retry-After",
          result.retryAfterSeconds
        );

        response.status(429).json({
          error: "RATE_LIMIT_EXCEEDED",
          message: "Too many requests. Retry after the indicated interval.",
          retryAfterSeconds: result.retryAfterSeconds,
        });

        return;
      }

      next();
    } catch {
      // Fail closed if the limiter cannot safely evaluate a request.
      response.status(503).json({
        error: "RATE_LIMIT_UNAVAILABLE",
        message: "Request protection is temporarily unavailable.",
      });
    }
  };
}
