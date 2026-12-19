
import {
  createHash,
  randomUUID,
  generateKeyPairSync,
  createPrivateKey,
  createPublicKey
} from "crypto";
import { promises as fs } from "fs";
import path from "path";

interface ExecutiveIdentity {
  identityId: string;
  identityName: string;
  identityType: "AUTONOMOUS_EXECUTIVE_SERVICE";
  organization: string;
  executiveGoverningOfficer: string;
  authorityLevel: "LIMITED_DELEGATED_SERVICE";
  status: "PENDING_ACTIVATION";
  createdAt: string;
  publicKeyFingerprint: string;
  publicKey: string;
  keyAlgorithm: "Ed25519";
  authorityNotice: string;
}

interface IdentityManifest {
  identity: ExecutiveIdentity;
  keyStorageReference: string;
  manifestHash: string;
  generatedAt: string;
}

const OUTPUT_DIRECTORY = path.resolve(
  process.cwd(),
  "secure-identity"
);

const IDENTITY_FILE = path.join(
  OUTPUT_DIRECTORY,
  "executive-identity.json"
);

const PRIVATE_KEY_FILE = path.join(
  OUTPUT_DIRECTORY,
  "executive-identity-private.pem"
);

const PUBLIC_KEY_FILE = path.join(
  OUTPUT_DIRECTORY,
  "executive-identity-public.pem"
);

const ORGANIZATION =
  "New World Order Health and Wellbeing Ministries DAO, LLC";

const EXECUTIVE_GOVERNING_OFFICER =
  "Pat Tarwater Jr.";

function calculateFingerprint(publicKey: string): string {
  return createHash("sha256")
    .update(publicKey, "utf8")
    .digest("hex");
}

function canonicalize(value: unknown): string {
  if (
    value === null ||
    typeof value !== "object"
  ) {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map(canonicalize).join(",")}]`;
  }

  const object = value as Record<string, unknown>;

  return `{${Object.keys(object)
    .sort()
    .map(
      (key) =>
        `${JSON.stringify(key)}:${canonicalize(object[key])}`
    )
    .join(",")}}`;
}

function calculateManifestHash(
  identity: ExecutiveIdentity
): string {
  return createHash("sha256")
    .update(canonicalize(identity), "utf8")
    .digest("hex");
}

async function ensureSecureDirectory(): Promise<void> {
  await fs.mkdir(OUTPUT_DIRECTORY, {
    recursive: true,
    mode: 0o700
  });

  await fs.chmod(OUTPUT_DIRECTORY, 0o700);
}

async function ensureIdentityDoesNotExist(): Promise<void> {
  const files = [
    IDENTITY_FILE,
    PRIVATE_KEY_FILE,
    PUBLIC_KEY_FILE
  ];

  for (const file of files) {
    try {
      await fs.access(file);

      throw new Error(
        `Identity artifact already exists: ${file}. ` +
        "Do not overwrite an existing identity or key."
      );
    } catch (error) {
      const nodeError = error as NodeJS.ErrnoException;

      if (nodeError.code !== "ENOENT") {
        throw error;
      }
    }
  }
}

async function writePrivateKey(
  privateKey: string
): Promise<void> {
  await fs.writeFile(
    PRIVATE_KEY_FILE,
    privateKey,
    {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx"
    }
  );

  await fs.chmod(PRIVATE_KEY_FILE, 0o600);
}

async function writePublicKey(
  publicKey: string
): Promise<void> {
  await fs.writeFile(
    PUBLIC_KEY_FILE,
    publicKey,
    {
      encoding: "utf8",
      mode: 0o644,
      flag: "wx"
    }
  );
}

async function writeIdentityManifest(
  manifest: IdentityManifest
): Promise<void> {
  await fs.writeFile(
    IDENTITY_FILE,
    JSON.stringify(manifest, null, 2),
    {
      encoding: "utf8",
      mode: 0o600,
      flag: "wx"
    }
  );

  await fs.chmod(IDENTITY_FILE, 0o600);
}

function validateGeneratedKeyPair(
  privateKeyPem: string,
  publicKeyPem: string
): void {
  const privateKey = createPrivateKey(privateKeyPem);
  const publicKey = createPublicKey(publicKeyPem);

  if (
    privateKey.asymmetricKeyType !== "ed25519" ||
    publicKey.asymmetricKeyType !== "ed25519"
  ) {
    throw new Error(
      "Generated key pair does not use the required Ed25519 algorithm."
    );
  }
}

async function createExecutiveIdentity(): Promise<void> {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "This local key-generation script is disabled in production. " +
      "Use an approved KMS or HSM provisioning process."
    );
  }

  await ensureSecureDirectory();
  await ensureIdentityDoesNotExist();

  const identityId = randomUUID();
  const createdAt = new Date().toISOString();

  const keyPair = generateKeyPairSync("ed25519", {
    publicKeyEncoding: {
      type: "spki",
      format: "pem"
    },
    privateKeyEncoding: {
      type: "pkcs8",
      format: "pem"
    }
  });

  validateGeneratedKeyPair(
    keyPair.privateKey,
    keyPair.publicKey
  );

  const fingerprint = calculateFingerprint(
    keyPair.publicKey
  );

  const identity: ExecutiveIdentity = {
    identityId,
    identityName: "BEAST 3.0 Autonomous Vice President",
    identityType: "AUTONOMOUS_EXECUTIVE_SERVICE",
    organization: ORGANIZATION,
    executiveGoverningOfficer:
      EXECUTIVE_GOVERNING_OFFICER,
    authorityLevel: "LIMITED_DELEGATED_SERVICE",
    status: "PENDING_ACTIVATION",
    createdAt,
    publicKeyFingerprint: fingerprint,
    publicKey: keyPair.publicKey,
    keyAlgorithm: "Ed25519",
    authorityNotice:
      "This is a software service identity. It is not a human officer, " +
      "does not impersonate the Executive Governing Officer, and has " +
      "no authority beyond independently verified, active delegation."
  };

  const manifest: IdentityManifest = {
    identity,
    keyStorageReference:
      "LOCAL_DEVELOPMENT_ONLY: secure-identity/executive-identity-private.pem",
    manifestHash: calculateManifestHash(identity),
    generatedAt: new Date().toISOString()
  };

  let privateKeyWritten = false;
  let publicKeyWritten = false;

  try {
    await writePrivateKey(keyPair.privateKey);
    privateKeyWritten = true;

    await writePublicKey(keyPair.publicKey);
    publicKeyWritten = true;

    await writeIdentityManifest(manifest);
  } catch (error) {
    const cleanupErrors: string[] = [];

    for (const [written, file] of [
      [publicKeyWritten, PUBLIC_KEY_FILE],
      [privateKeyWritten, PRIVATE_KEY_FILE]
    ] as const) {
      if (!written) {
        continue;
      }

      try {
        await fs.unlink(file);
      } catch {
        cleanupErrors.push(file);
      }
    }

    if (cleanupErrors.length > 0) {
      throw new Error(
        "Identity creation failed and cleanup was incomplete. " +
        "Securely isolate the generated artifacts: " +
        cleanupErrors.join(", ")
      );
    }

    throw error;
  }

  process.stdout.write(
    "\nBEAST 3.0 service identity created.\n\n"
  );

  process.stdout.write(
    `Identity ID: ${identity.identityId}\n`
  );

  process.stdout.write(
    `Identity: ${identity.identityName}\n`
  );

  process.stdout.write(
    `Authority: ${identity.authorityLevel}\n`
  );

  process.stdout.write(
    `Status: ${identity.status}\n`
  );

  process.stdout.write(
    `Algorithm: ${identity.keyAlgorithm}\n`
  );

  process.stdout.write(
    `Public key fingerprint: ${fingerprint}\n`
  );

  process.stdout.write(
    `Manifest hash: ${manifest.manifestHash}\n\n`
  );

  process.stdout.write(
    "IMPORTANT: This identity is not activated and has no " +
    "independent executive authority.\n"
  );

  process.stdout.write(
    "Protect the private key. Never commit it to GitHub.\n"
  );

  process.stdout.write(
    "Production deployments must use managed key storage.\n"
  );
}

createExecutiveIdentity().catch((error: unknown) => {
  process.stderr.write(
    `Executive identity creation failed: ${
      error instanceof Error
        ? error.message
        : "Unknown error"
    }\n`
  );

  process.exitCode = 1;
});
