
import {
  createPublicKey,
  KeyObject,
  timingSafeEqual,
  verify,
} from "node:crypto";
import {
  NextFunction,
  Request,
  Response,
} from "express";

export type AuthenticatedRole =
  | "GOVERNING_OFFICER"
  | "EXECUTIVE_ADMIN"
  | "VICE_PRESIDENT"
  | "OPERATIONS"
  | "AUDITOR"
  | "SYSTEM_SERVICE";

export interface AuthenticatedIdentity {
  actorId: string;
  role: AuthenticatedRole;
  organizationId: string;
  tokenId: string;
  issuedAt: number;
  expiresAt: number;
  scopes: string[];
}

export interface AuthenticationConfiguration {
  issuer: string;
  audience: string;
  publicKeys: Record<string, string>;
  clockToleranceSeconds: number;
  maximumTokenLifetimeSeconds: number;
  revokedTokenIds?: Set<string>;
}

interface TokenHeader {
  alg: string;
  typ?: string;
  kid: string;
}

interface TokenPayload {
  sub: string;
  role: AuthenticatedRole;
  organizationId: string;
  jti: string;
  iss: string;
  aud: string | string[];
  iat: number;
  exp: number;
  scope?: string[];
}

declare global {
  namespace Express {
    interface Request {
      authenticatedIdentity?: AuthenticatedIdentity;
    }
  }
}

function decodeBase64Url(value: string): Buffer {
  if (
    !value ||
    !/^[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw new Error("Invalid token encoding.");
  }

  const decoded = Buffer.from(value, "base64url");

  if (decoded.toString("base64url") !== value) {
    throw new Error("Non-canonical token encoding.");
  }

  return decoded;
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}

function parseJson<T>(value: Buffer): T {
  return JSON.parse(value.toString("utf8")) as T;
}

function isValidRole(value: unknown): value is AuthenticatedRole {
  return [
    "GOVERNING_OFFICER",
    "EXECUTIVE_ADMIN",
    "VICE_PRESIDENT",
    "OPERATIONS",
    "AUDITOR",
    "SYSTEM_SERVICE",
  ].includes(value as string);
}

function isValidString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.length <= 256
  );
}

function loadPublicKey(pem: string): KeyObject {
  return createPublicKey(pem);
}

export class AuthenticationService {
  private readonly configuration: AuthenticationConfiguration;
  private readonly trustedKeys = new Map<string, KeyObject>();

  constructor(configuration: AuthenticationConfiguration) {
    this.validateConfiguration(configuration);
    this.configuration = configuration;

    for (const [keyId, pem] of Object.entries(
      configuration.publicKeys
    )) {
      if (!keyId.trim() || !pem.trim()) {
        throw new Error("Invalid authentication public key.");
      }

      this.trustedKeys.set(keyId, loadPublicKey(pem));
    }
  }

  authenticate(token: string): AuthenticatedIdentity {
    const segments = token.split(".");

    if (segments.length !== 3) {
      throw new Error("Malformed bearer token.");
    }

    const [encodedHeader, encodedPayload, encodedSignature] =
      segments;

    const header = parseJson<TokenHeader>(
      decodeBase64Url(encodedHeader)
    );

    const payload = parseJson<TokenPayload>(
      decodeBase64Url(encodedPayload)
    );

    if (
      header.alg !== "RS256" ||
      header.typ !== "JWT" ||
      !isValidString(header.kid)
    ) {
      throw new Error("Unsupported token header.");
    }

    const publicKey = this.trustedKeys.get(header.kid);

    if (!publicKey) {
      throw new Error("Untrusted signing key.");
    }

    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const signature = decodeBase64Url(encodedSignature);

    const signatureValid = verify(
      "RSA-SHA256",
      Buffer.from(signingInput),
      publicKey,
      signature
    );

    if (!signatureValid) {
      throw new Error("Invalid token signature.");
    }

    this.validatePayload(payload);

    if (
      this.configuration.revokedTokenIds?.has(payload.jti)
    ) {
      throw new Error("Token has been revoked.");
    }

    return {
      actorId: payload.sub,
      role: payload.role,
      organizationId: payload.organizationId,
      tokenId: payload.jti,
      issuedAt: payload.iat,
      expiresAt: payload.exp,
      scopes: [...(payload.scope ?? [])],
    };
  }

  private validatePayload(payload: TokenPayload): void {
    const now = Math.floor(Date.now() / 1000);
    const tolerance =
      this.configuration.clockToleranceSeconds;

    if (
      !isValidString(payload.sub) ||
      !isValidString(payload.organizationId) ||
      !isValidString(payload.jti) ||
      !isValidRole(payload.role)
    ) {
      throw new Error("Invalid token identity claims.");
    }

    if (
      payload.iss !== this.configuration.issuer ||
      !this.audienceMatches(payload.aud)
    ) {
      throw new Error("Invalid token issuer or audience.");
    }

    if (
      !Number.isSafeInteger(payload.iat) ||
      !Number.isSafeInteger(payload.exp) ||
      payload.iat > now + tolerance ||
      payload.exp <= now - tolerance ||
      payload.exp <= payload.iat
    ) {
      throw new Error("Token is expired or has invalid timestamps.");
    }

    if (
      payload.exp - payload.iat >
      this.configuration.maximumTokenLifetimeSeconds
    ) {
      throw new Error("Token lifetime exceeds configured maximum.");
    }

    if (
      payload.scope !== undefined &&
      (
        !Array.isArray(payload.scope) ||
        payload.scope.length > 100 ||
        payload.scope.some(
          (scope) =>
            typeof scope !== "string" ||
            !/^[a-z0-9:_-]{1,100}$/i.test(scope)
        )
      )
    ) {
      throw new Error("Invalid token scopes.");
    }
  }

  private audienceMatches(
    audience: string | string[]
  ): boolean {
    if (typeof audience === "string") {
      return safeEqual(
        audience,
        this.configuration.audience
      );
    }

    return (
      Array.isArray(audience) &&
      audience.some(
        (entry) =>
          typeof entry === "string" &&
          safeEqual(entry, this.configuration.audience)
      )
    );
  }

  private validateConfiguration(
    configuration: AuthenticationConfiguration
  ): void {
    if (
      !configuration.issuer?.trim() ||
      !configuration.audience?.trim() ||
      !configuration.publicKeys ||
      Object.keys(configuration.publicKeys).length === 0
    ) {
      throw new Error(
        "Authentication requires an issuer, audience, and trusted public keys."
      );
    }

    if (
      !Number.isSafeInteger(
        configuration.clockToleranceSeconds
      ) ||
      configuration.clockToleranceSeconds < 0 ||
      configuration.clockToleranceSeconds > 300
    ) {
      throw new Error("Invalid clock tolerance.");
    }

    if (
      !Number.isSafeInteger(
        configuration.maximumTokenLifetimeSeconds
      ) ||
      configuration.maximumTokenLifetimeSeconds < 60
    ) {
      throw new Error("Invalid maximum token lifetime.");
    }
  }
}

export function createAuthenticationMiddleware(
  service: AuthenticationService
) {
  return (
    request: Request,
    response: Response,
    next: NextFunction
  ): void => {
    const authorization = request.headers.authorization;

    if (
      typeof authorization !== "string" ||
      !authorization.startsWith("Bearer ")
    ) {
      response.status(401).json({
        error: "AUTHENTICATION_REQUIRED",
        message: "A valid bearer token is required.",
      });
      return;
    }

    const token = authorization.slice(7).trim();

    if (!token || token.length > 16_384) {
      response.status(401).json({
        error: "INVALID_CREDENTIAL",
        message: "The supplied credential is invalid.",
      });
      return;
    }

    try {
      request.authenticatedIdentity =
        service.authenticate(token);

      next();
    } catch {
      response.status(401).json({
        error: "INVALID_CREDENTIAL",
        message: "Authentication could not be verified.",
      });
    }
  };
}
