```typescript
import {
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
} from "node:crypto";

export interface AuditCheckpointPayload {
  readonly checkpointId: string;
  readonly sequence: number;
  readonly lastEventHash: string;
  readonly createdAt: string;
  readonly algorithm: "ed25519";
}

export interface SignedAuditCheckpoint extends AuditCheckpointPayload {
  readonly keyId: string;
  readonly signature: string;
}

export interface AuditSigningKeyProvider {
  /**
   * Retrieve a private signing key from a secure key-management
   * service, HSM, or protected secret store.
   */
  getPrivateKey(keyId: string): Promise<string | Buffer | null>;

  /**
   * Retrieve the public key associated with a signing key ID.
   * Historical public keys must remain available after rotation.
   */
  getPublicKey(keyId: string): Promise<string | Buffer | null>;
}

export interface AuditCheckpointVerificationResult {
  readonly valid: boolean;
  readonly reason: string;
  readonly keyId?: string;
  readonly checkpointId?: string;
}

/**
 * Produces a deterministic representation of the checkpoint.
 *
 * Explicit property ordering ensures the same payload produces
 * the same signed bytes regardless of object construction order.
 */
export function canonicalizeCheckpoint(
  payload: AuditCheckpointPayload,
): string {
  return JSON.stringify({
    checkpointId: payload.checkpointId,
    sequence: payload.sequence,
    lastEventHash: payload.lastEventHash,
    createdAt: payload.createdAt,
    algorithm: payload.algorithm,
  });
}

function validatePayload(
  payload: AuditCheckpointPayload,
): void {
  if (!payload || typeof payload !== "object") {
    throw new Error("Checkpoint payload is required.");
  }

  if (
    typeof payload.checkpointId !== "string" ||
    payload.checkpointId.trim().length === 0
  ) {
    throw new Error("Checkpoint ID is required.");
  }

  if (
    !Number.isSafeInteger(payload.sequence) ||
    payload.sequence <= 0
  ) {
    throw new Error("Checkpoint sequence must be a positive safe integer.");
  }

  if (
    typeof payload.lastEventHash !== "string" ||
    payload.lastEventHash.trim().length === 0
  ) {
    throw new Error("Last event hash is required.");
  }

  if (
    typeof payload.createdAt !== "string" ||
    Number.isNaN(Date.parse(payload.createdAt))
  ) {
    throw new Error("Checkpoint creation timestamp is invalid.");
  }

  if (payload.algorithm !== "ed25519") {
    throw new Error("Unsupported checkpoint signature algorithm.");
  }
}

export class AuditCheckpointSigner {
  constructor(
    private readonly keyProvider: AuditSigningKeyProvider,
  ) {}

  /**
   * Signs an audit checkpoint using an Ed25519 private key.
   *
   * The private key is never stored in this class or returned
   * to the caller.
   */
  async signCheckpoint(
    payload: AuditCheckpointPayload,
    keyId: string,
  ): Promise<SignedAuditCheckpoint> {
    validatePayload(payload);

    if (!keyId || keyId.trim().length === 0) {
      throw new Error("A signing key ID is required.");
    }

    const privateKeyPem =
      await this.keyProvider.getPrivateKey(keyId);

    if (!privateKeyPem) {
      throw new Error(
        `Private signing key unavailable for key ID: ${keyId}`,
      );
    }

    const privateKey = createPrivateKey(privateKeyPem);

    if (privateKey.asymmetricKeyType !== "ed25519") {
      throw new Error("Signing key must use Ed25519.");
    }

    const canonicalPayload = canonicalizeCheckpoint(payload);

    const signature = cryptoSign(
      null,
      Buffer.from(canonicalPayload, "utf8"),
      privateKey,
    ).toString("base64url");

    return {
      ...payload,
      keyId,
      signature,
    };
  }

  /**
   * Verifies the signature and integrity of a signed checkpoint.
   *
   * Verification fails closed when the key is unavailable,
   * the payload is malformed, or the signature does not match.
   */
  async verifyCheckpoint(
    checkpoint: SignedAuditCheckpoint,
  ): Promise<AuditCheckpointVerificationResult> {
    try {
      if (!checkpoint || typeof checkpoint !== "object") {
        return {
          valid: false,
          reason: "Checkpoint is missing or invalid.",
        };
      }

      validatePayload(checkpoint);

      if (
        typeof checkpoint.keyId !== "string" ||
        checkpoint.keyId.trim().length === 0
      ) {
        return {
          valid: false,
          reason: "Signing key ID is missing.",
          checkpointId: checkpoint.checkpointId,
        };
      }

      if (
        typeof checkpoint.signature !== "string" ||
        checkpoint.signature.length === 0
      ) {
        return {
          valid: false,
          reason: "Checkpoint signature is missing.",
          keyId: checkpoint.keyId,
          checkpointId: checkpoint.checkpointId,
        };
      }

      const publicKeyPem =
        await this.keyProvider.getPublicKey(checkpoint.keyId);

      if (!publicKeyPem) {
        return {
          valid: false,
          reason: "Public verification key is unavailable.",
          keyId: checkpoint.keyId,
          checkpointId: checkpoint.checkpointId,
        };
      }

      const publicKey = createPublicKey(publicKeyPem);

      if (publicKey.asymmetricKeyType !== "ed25519") {
        return {
          valid: false,
          reason: "Verification key must use Ed25519.",
          keyId: checkpoint.keyId,
          checkpointId: checkpoint.checkpointId,
        };
      }

      const payload: AuditCheckpointPayload = {
        checkpointId: checkpoint.checkpointId,
        sequence: checkpoint.sequence,
        lastEventHash: checkpoint.lastEventHash,
        createdAt: checkpoint.createdAt,
        algorithm: checkpoint.algorithm,
      };

      const canonicalPayload = canonicalizeCheckpoint(payload);
      const signatureBytes = Buffer.from(
        checkpoint.signature,
        "base64url",
      );

      const valid = cryptoVerify(
        null,
        Buffer.from(canonicalPayload, "utf8"),
        publicKey,
        signatureBytes,
      );

      return {
        valid,
        reason: valid
          ? "Checkpoint signature verified."
          : "Checkpoint signature verification failed.",
        keyId: checkpoint.keyId,
        checkpointId: checkpoint.checkpointId,
      };
    } catch {
      return {
        valid: false,
        reason: "Checkpoint verification could not be completed.",
        keyId:
          typeof checkpoint?.keyId === "string"
            ? checkpoint.keyId
            : undefined,
        checkpointId:
          typeof checkpoint?.checkpointId === "string"
            ? checkpoint.checkpointId
            : undefined,
      };
    }
  }
}
```
