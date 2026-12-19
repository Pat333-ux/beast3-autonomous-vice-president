```typescript
import {
  generateKeyPairSync,
} from "node:crypto";

import {
  AuditCheckpointSigner,
  AuditCheckpointPayload,
  AuditSigningKeyProvider,
} from "../../src/decisions/audit-checkpoint-signing";

describe("AuditCheckpointSigner", () => {
  const keyId = "beast3-audit-key-001";

  const { privateKey, publicKey } = generateKeyPairSync(
    "ed25519",
    {
      privateKeyEncoding: {
        type: "pkcs8",
        format: "pem",
      },
      publicKeyEncoding: {
        type: "spki",
        format: "pem",
      },
    },
  );

  const keys = new Map<string, {
    privateKey: string;
    publicKey: string;
  }>();

  keys.set(keyId, {
    privateKey,
    publicKey,
  });

  const provider: AuditSigningKeyProvider = {
    async getPrivateKey(requestedKeyId) {
      return keys.get(requestedKeyId)?.privateKey ?? null;
    },

    async getPublicKey(requestedKeyId) {
      return keys.get(requestedKeyId)?.publicKey ?? null;
    },
  };

  const signer = new AuditCheckpointSigner(provider);

  const validPayload: AuditCheckpointPayload = {
    checkpointId: "checkpoint-0001",
    sequence: 1,
    lastEventHash: "sha256-example-event-hash",
    createdAt: "2026-12-19T12:00:00.000Z",
    algorithm: "ed25519",
  };

  it("signs a valid audit checkpoint", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    expect(signed.checkpointId).toBe(
      validPayload.checkpointId,
    );

    expect(signed.keyId).toBe(keyId);
    expect(signed.signature).toBeTruthy();
    expect(signed.algorithm).toBe("ed25519");
  });

  it("verifies an authentic checkpoint", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    const result = await signer.verifyCheckpoint(signed);

    expect(result.valid).toBe(true);
    expect(result.keyId).toBe(keyId);
    expect(result.checkpointId).toBe(
      validPayload.checkpointId,
    );
  });

  it("rejects a checkpoint with a modified event hash", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    const tampered = {
      ...signed,
      lastEventHash: "modified-event-hash",
    };

    const result = await signer.verifyCheckpoint(tampered);

    expect(result.valid).toBe(false);
    expect(result.reason).toBe(
      "Checkpoint signature verification failed.",
    );
  });

  it("rejects a checkpoint with a modified sequence", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    const tampered = {
      ...signed,
      sequence: 999,
    };

    const result = await signer.verifyCheckpoint(tampered);

    expect(result.valid).toBe(false);
  });

  it("rejects a checkpoint with a modified timestamp", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    const tampered = {
      ...signed,
      createdAt: "2026-12-20T12:00:00.000Z",
    };

    const result = await signer.verifyCheckpoint(tampered);

    expect(result.valid).toBe(false);
  });

  it("rejects a checkpoint signed with an unavailable key", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    const unknownKeyCheckpoint = {
      ...signed,
      keyId: "unknown-key",
    };

    const result = await signer.verifyCheckpoint(
      unknownKeyCheckpoint,
    );

    expect(result.valid).toBe(false);
    expect(result.reason).toBe(
      "Public verification key is unavailable.",
    );
  });

  it("rejects signing when the private key is unavailable", async () => {
    await expect(
      signer.signCheckpoint(
        validPayload,
        "missing-private-key",
      ),
    ).rejects.toThrow(
      "Private signing key unavailable",
    );
  });

  it("rejects an invalid checkpoint sequence", async () => {
    const invalidPayload = {
      ...validPayload,
      sequence: 0,
    };

    await expect(
      signer.signCheckpoint(
        invalidPayload,
        keyId,
      ),
    ).rejects.toThrow(
      "Checkpoint sequence must be a positive safe integer.",
    );
  });

  it("rejects an invalid checkpoint timestamp", async () => {
    const invalidPayload = {
      ...validPayload,
      createdAt: "not-a-date",
    };

    await expect(
      signer.signCheckpoint(
        invalidPayload,
        keyId,
      ),
    ).rejects.toThrow(
      "Checkpoint creation timestamp is invalid.",
    );
  });

  it("rejects an empty signing key ID", async () => {
    await expect(
      signer.signCheckpoint(
        validPayload,
        "",
      ),
    ).rejects.toThrow(
      "A signing key ID is required.",
    );
  });

  it("supports verification using a retained historical public key", async () => {
    const historicalKeyId = "beast3-audit-key-000";

    const historicalKeys = generateKeyPairSync(
      "ed25519",
      {
        privateKeyEncoding: {
          type: "pkcs8",
          format: "pem",
        },
        publicKeyEncoding: {
          type: "spki",
          format: "pem",
        },
      },
    );

    keys.set(historicalKeyId, {
      privateKey: historicalKeys.privateKey,
      publicKey: historicalKeys.publicKey,
    });

    const historicalCheckpoint = await signer.signCheckpoint(
      validPayload,
      historicalKeyId,
    );

    // Simulate key rotation: remove access to the old private key,
    // but retain its public key for historical verification.
    keys.set(historicalKeyId, {
      privateKey: "",
      publicKey: historicalKeys.publicKey,
    });

    const result = await signer.verifyCheckpoint(
      historicalCheckpoint,
    );

    expect(result.valid).toBe(true);
    expect(result.keyId).toBe(historicalKeyId);
  });

  it("rejects a missing signature", async () => {
    const signed = await signer.signCheckpoint(
      validPayload,
      keyId,
    );

    const unsigned = {
      ...signed,
      signature: "",
    };

    const result = await signer.verifyCheckpoint(unsigned);

    expect(result.valid).toBe(false);
    expect(result.reason).toBe(
      "Checkpoint signature is missing.",
    );
  });
});
```
