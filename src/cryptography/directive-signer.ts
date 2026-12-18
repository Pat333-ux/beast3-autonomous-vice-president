
import {
  createPrivateKey,
  sign as cryptoSign,
  createHash,
  type KeyObject
} from "node:crypto";

import type {
  SignatureAlgorithm,
  SignedDirective
} from "./signature-verifier";

export interface DirectiveSigningRequest {
  directiveId: string;
  actorId: string;
  payload: string;
  keyId: string;
  algorithm: SignatureAlgorithm;
}

export interface SigningKey {
  keyId: string;
  actorId: string;
  privateKeyPem: string;
  algorithm: SignatureAlgorithm;
  active: boolean;
}

export interface SignedDirectiveReceipt {
  directive: SignedDirective;
  payloadHash: string;
  signingFingerprint: string;
}

export class DirectiveSigner {
  private readonly signingKeys = new Map<
    string,
    SigningKey
  >();

  registerSigningKey(key: SigningKey): void {
    if (
      !key.keyId.trim() ||
      !key.actorId.trim() ||
      !key.privateKeyPem.trim()
    ) {
      throw new Error(
        "Signing key fields are required."
      );
    }

    if (
      key.algorithm !== "RSA-SHA256" &&
      key.algorithm !== "ECDSA-SHA256" &&
      key.algorithm !== "ED25519"
    ) {
      throw new Error(
        "Unsupported signing algorithm."
      );
    }

    const privateKey = createPrivateKey(
      key.privateKeyPem
    );

    this.validateKeyType(
      key.algorithm,
      privateKey
    );

    this.signingKeys.set(
      key.keyId,
      structuredClone(key)
    );
  }

  deactivateSigningKey(keyId: string): boolean {
    const key = this.signingKeys.get(keyId);

    if (!key) {
      return false;
    }

    this.signingKeys.set(keyId, {
      ...key,
      active: false
    });

    return true;
  }

  signDirective(
    request: DirectiveSigningRequest
  ): SignedDirectiveReceipt {
    this.validateRequest(request);

    const key = this.signingKeys.get(
      request.keyId
    );

    if (!key) {
      throw new Error(
        "Signing key is not registered."
      );
    }

    if (!key.active) {
      throw new Error(
        "Signing key is inactive."
      );
    }

    if (key.actorId !== request.actorId) {
      throw new Error(
        "Signing actor does not match key owner."
      );
    }

    if (key.algorithm !== request.algorithm) {
      throw new Error(
        "Requested algorithm does not match key."
      );
    }

    const privateKey: KeyObject =
      createPrivateKey(key.privateKeyPem);

    const payload = Buffer.from(
      request.payload,
      "utf8"
    );

    const signature = this.createSignature(
      request.algorithm,
      payload,
      privateKey
    );

    const directive: SignedDirective = {
      directiveId: request.directiveId,
      actorId: request.actorId,
      payload: request.payload,
      signature: signature.toString("base64"),
      algorithm: request.algorithm,
      keyId: request.keyId,
      signedAt: new Date().toISOString()
    };

    const payloadHash = createHash("sha256")
      .update(payload)
      .digest("hex");

    const signingFingerprint = createHash("sha256")
      .update(signature)
      .digest("hex");

    return {
      directive,
      payloadHash,
      signingFingerprint
    };
  }

  private createSignature(
    algorithm: SignatureAlgorithm,
    payload: Buffer,
    privateKey: KeyObject
  ): Buffer {
    switch (algorithm) {
      case "RSA-SHA256":
        return cryptoSign(
          "RSA-SHA256",
          payload,
          privateKey
        );

      case "ECDSA-SHA256":
        return cryptoSign(
          "sha256",
          payload,
          {
            key: privateKey,
            dsaEncoding: "der"
          }
        );

      case "ED25519":
        return cryptoSign(
          null,
          payload,
          privateKey
        );

      default:
        throw new Error(
          "Unsupported signing algorithm."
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
        "Private key type does not match algorithm."
      );
    }
  }

  private validateRequest(
    request: DirectiveSigningRequest
  ): void {
    if (
      !request.directiveId.trim() ||
      !request.actorId.trim() ||
      !request.keyId.trim() ||
      !request.payload.trim()
    ) {
      throw new Error(
        "Directive ID, actor ID, key ID, and payload are required."
      );
    }

    if (request.payload.length > 100000) {
      throw new Error(
        "Directive payload exceeds maximum size."
      );
    }
  }
}
