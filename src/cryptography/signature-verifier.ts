
import {
  createPublicKey,
  verify as cryptoVerify,
  type KeyObject
} from "node:crypto";

export type SignatureAlgorithm =
  | "RSA-SHA256"
  | "ECDSA-SHA256"
  | "ED25519";

export interface SignedDirective {
  directiveId: string;
  actorId: string;
  payload: string;
  signature: string;
  algorithm: SignatureAlgorithm;
  keyId: string;
  signedAt: string;
}

export interface TrustedPublicKey {
  keyId: string;
  actorId: string;
  publicKeyPem: string;
  algorithm: SignatureAlgorithm;
  active: boolean;
  validFrom: string;
  expiresAt?: string;
}

export interface SignatureVerificationResult {
  valid: boolean;
  directiveId: string;
  actorId: string;
  keyId: string;
  verifiedAt: string;
  reason:
    | "VALID"
    | "KEY_NOT_FOUND"
    | "KEY_INACTIVE"
    | "ACTOR_MISMATCH"
    | "ALGORITHM_MISMATCH"
    | "KEY_NOT_YET_VALID"
    | "KEY_EXPIRED"
    | "INVALID_TIMESTAMP"
    | "INVALID_SIGNATURE"
    | "MALFORMED_INPUT";
}

export class SignatureVerifier {
  private readonly trustedKeys = new Map<
    string,
    TrustedPublicKey
  >();

  registerKey(key: TrustedPublicKey): void {
    if (
      !key.keyId.trim() ||
      !key.actorId.trim() ||
      !key.publicKeyPem.trim()
    ) {
      throw new Error(
        "Key ID, actor ID, and public key are required."
      );
    }

    if (
      Number.isNaN(Date.parse(key.validFrom)) ||
      (key.expiresAt &&
        Number.isNaN(Date.parse(key.expiresAt)))
    ) {
      throw new Error(
        "Key validity timestamps are invalid."
      );
    }

    createPublicKey(key.publicKeyPem);

    this.trustedKeys.set(
      key.keyId,
      structuredClone(key)
    );
  }

  deactivateKey(keyId: string): boolean {
    const key = this.trustedKeys.get(keyId);

    if (!key) {
      return false;
    }

    this.trustedKeys.set(keyId, {
      ...key,
      active: false
    });

    return true;
  }

  verifyDirective(
    directive: SignedDirective
  ): SignatureVerificationResult {
    const verifiedAt = new Date().toISOString();

    const result = (
      valid: boolean,
      reason: SignatureVerificationResult["reason"]
    ): SignatureVerificationResult => ({
      valid,
      directiveId: directive.directiveId,
      actorId: directive.actorId,
      keyId: directive.keyId,
      verifiedAt,
      reason
    });

    if (
      !directive.directiveId?.trim() ||
      !directive.actorId?.trim() ||
      !directive.payload ||
      !directive.signature ||
      !directive.keyId?.trim() ||
      !directive.signedAt
    ) {
      return result(false, "MALFORMED_INPUT");
    }

    const signedAt = Date.parse(directive.signedAt);

    if (Number.isNaN(signedAt)) {
      return result(false, "INVALID_TIMESTAMP");
    }

    const key = this.trustedKeys.get(
      directive.keyId
    );

    if (!key) {
      return result(false, "KEY_NOT_FOUND");
    }

    if (!key.active) {
      return result(false, "KEY_INACTIVE");
    }

    if (key.actorId !== directive.actorId) {
      return result(false, "ACTOR_MISMATCH");
    }

    if (key.algorithm !== directive.algorithm) {
      return result(false, "ALGORITHM_MISMATCH");
    }

    const signedTime = new Date(signedAt).getTime();

    if (
      signedTime <
      new Date(key.validFrom).getTime()
    ) {
      return result(false, "KEY_NOT_YET_VALID");
    }

    if (
      key.expiresAt &&
      signedTime >
      new Date(key.expiresAt).getTime()
    ) {
      return result(false, "KEY_EXPIRED");
    }

    try {
      const publicKey: KeyObject =
        createPublicKey(key.publicKeyPem);

      const signature = Buffer.from(
        directive.signature,
        "base64"
      );

      if (signature.length === 0) {
        return result(false, "INVALID_SIGNATURE");
      }

      const valid = this.verifyCryptographicSignature(
        directive.algorithm,
        Buffer.from(directive.payload, "utf8"),
        signature,
        publicKey
      );

      return result(
        valid,
        valid ? "VALID" : "INVALID_SIGNATURE"
      );
    } catch {
      return result(false, "MALFORMED_INPUT");
    }
  }

  private verifyCryptographicSignature(
    algorithm: SignatureAlgorithm,
    payload: Buffer,
    signature: Buffer,
    publicKey: KeyObject
  ): boolean {
    switch (algorithm) {
      case "RSA-SHA256":
        return cryptoVerify(
          "RSA-SHA256",
          payload,
          publicKey,
          signature
        );

      case "ECDSA-SHA256":
        return cryptoVerify(
          "sha256",
          payload,
          {
            key: publicKey,
            dsaEncoding: "der"
          },
          signature
        );

      case "ED25519":
        return cryptoVerify(
          null,
          payload,
          publicKey,
          signature
        );

      default:
        return false;
    }
  }
}
