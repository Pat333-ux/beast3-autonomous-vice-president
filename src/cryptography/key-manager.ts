
import {
  createPublicKey,
  createHash,
  type KeyObject
} from "node:crypto";

import type {
  SignatureAlgorithm
} from "./signature-verifier";

export type ManagedKeyStatus =
  | "ACTIVE"
  | "INACTIVE"
  | "EXPIRED"
  | "REVOKED";

export interface ManagedKey {
  keyId: string;
  actorId: string;
  publicKeyPem: string;
  algorithm: SignatureAlgorithm;
  status: ManagedKeyStatus;
  createdAt: string;
  activatedAt?: string;
  expiresAt?: string;
  revokedAt?: string;
  fingerprint: string;
}

export interface KeyAuditEvent {
  eventId: string;
  keyId: string;
  actorId: string;
  action:
    | "REGISTERED"
    | "ACTIVATED"
    | "DEACTIVATED"
    | "REVOKED"
    | "EXPIRED";
  occurredAt: string;
  reason: string;
}

export interface RegisterKeyRequest {
  keyId: string;
  actorId: string;
  publicKeyPem: string;
  algorithm: SignatureAlgorithm;
  expiresAt?: string;
  reason: string;
}

export class KeyManager {
  private readonly keys = new Map<
    string,
    ManagedKey
  >();

  private readonly auditEvents: KeyAuditEvent[] = [];

  registerKey(
    request: RegisterKeyRequest
  ): ManagedKey {
    this.validateRegistration(request);

    if (this.keys.has(request.keyId)) {
      throw new Error(
        "Key ID already exists."
      );
    }

    const publicKey = createPublicKey(
      request.publicKeyPem
    );

    this.validateKeyType(
      request.algorithm,
      publicKey
    );

    const now = new Date().toISOString();

    const fingerprint = createHash("sha256")
      .update(
        publicKey.export({
          type: "spki",
          format: "der"
        })
      )
      .digest("hex");

    const key: ManagedKey = {
      keyId: request.keyId,
      actorId: request.actorId,
      publicKeyPem: request.publicKeyPem,
      algorithm: request.algorithm,
      status: "INACTIVE",
      createdAt: now,
      expiresAt: request.expiresAt,
      fingerprint
    };

    this.keys.set(key.keyId, key);

    this.recordEvent(
      key,
      "REGISTERED",
      request.reason
    );

    return structuredClone(key);
  }

  activateKey(
    keyId: string,
    reason: string
  ): ManagedKey {
    const key = this.requireKey(keyId);

    if (key.status === "REVOKED") {
      throw new Error(
        "Revoked keys cannot be activated."
      );
    }

    if (this.isExpired(key)) {
      key.status = "EXPIRED";

      this.recordEvent(
        key,
        "EXPIRED",
        "Key expired before activation."
      );

      throw new Error(
        "Expired keys cannot be activated."
      );
    }

    key.status = "ACTIVE";
    key.activatedAt = new Date().toISOString();

    this.recordEvent(
      key,
      "ACTIVATED",
      reason
    );

    return structuredClone(key);
  }

  deactivateKey(
    keyId: string,
    reason: string
  ): ManagedKey {
    const key = this.requireKey(keyId);

    if (key.status === "REVOKED") {
      throw new Error(
        "Revoked keys cannot be deactivated."
      );
    }

    key.status = "INACTIVE";

    this.recordEvent(
      key,
      "DEACTIVATED",
      reason
    );

    return structuredClone(key);
  }

  revokeKey(
    keyId: string,
    reason: string
  ): ManagedKey {
    const key = this.requireKey(keyId);

    if (key.status === "REVOKED") {
      return structuredClone(key);
    }

    key.status = "REVOKED";
    key.revokedAt = new Date().toISOString();

    this.recordEvent(
      key,
      "REVOKED",
      reason
    );

    return structuredClone(key);
  }

  getKey(keyId: string): ManagedKey | undefined {
    const key = this.keys.get(keyId);

    if (!key) {
      return undefined;
    }

    if (
      key.status === "ACTIVE" &&
      this.isExpired(key)
    ) {
      key.status = "EXPIRED";

      this.recordEvent(
        key,
        "EXPIRED",
        "Expiration detected during key lookup."
      );
    }

    return structuredClone(key);
  }

  getKeysForActor(actorId: string): ManagedKey[] {
    return Array.from(this.keys.values())
      .filter((key) => key.actorId === actorId)
      .map((key) => {
        if (
          key.status === "ACTIVE" &&
          this.isExpired(key)
        ) {
          key.status = "EXPIRED";

          this.recordEvent(
            key,
            "EXPIRED",
            "Expiration detected during actor lookup."
          );
        }

        return structuredClone(key);
      });
  }

  getAuditEvents(
    limit = 100
  ): KeyAuditEvent[] {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error(
        "Limit must be a positive integer."
      );
    }

    return this.auditEvents
      .slice(-limit)
      .map((event) => structuredClone(event));
  }

  private requireKey(keyId: string): ManagedKey {
    const key = this.keys.get(keyId);

    if (!key) {
      throw new Error(
        `Key not found: ${keyId}`
      );
    }

    return key;
  }

  private isExpired(key: ManagedKey): boolean {
    if (!key.expiresAt) {
      return false;
    }

    return (
      Date.now() >=
      new Date(key.expiresAt).getTime()
    );
  }

  private validateRegistration(
    request: RegisterKeyRequest
  ): void {
    if (
      !request.keyId.trim() ||
      !request.actorId.trim() ||
      !request.publicKeyPem.trim() ||
      !request.reason.trim()
    ) {
      throw new Error(
        "Key identity, public key, and registration reason are required."
      );
    }

    if (
      request.expiresAt &&
      Number.isNaN(Date.parse(request.expiresAt))
    ) {
      throw new Error(
        "Key expiration timestamp is invalid."
      );
    }

    if (
      request.expiresAt &&
      Date.parse(request.expiresAt) <= Date.now()
    ) {
      throw new Error(
        "Key expiration must be in the future."
      );
    }
  }

  private validateKeyType(
    algorithm: SignatureAlgorithm,
    key: KeyObject
  ): void {
    const valid =
      (algorithm === "RSA-SHA256" &&
        key.asymmetricKeyType === "rsa") ||
      (algorithm === "ECDSA-SHA256" &&
        key.asymmetricKeyType === "ec") ||
      (algorithm === "ED25519" &&
        key.asymmetricKeyType === "ed25519");

    if (!valid) {
      throw new Error(
        "Public key type does not match algorithm."
      );
    }
  }

  private recordEvent(
    key: ManagedKey,
    action: KeyAuditEvent["action"],
    reason: string
  ): void {
    this.auditEvents.push({
      eventId: cryptoRandomId(),
      keyId: key.keyId,
      actorId: key.actorId,
      action,
      occurredAt: new Date().toISOString(),
      reason
    });
  }
}

function cryptoRandomId(): string {
  return createHash("sha256")
    .update(
      `${Date.now()}:${Math.random()}:${Math.random()}`
    )
    .digest("hex")
    .slice(0, 32);
}
