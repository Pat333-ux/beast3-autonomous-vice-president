
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

const REQUIRED_VARIABLES = [
  "NODE_ENV",
  "PORT",
  "DATABASE_URL",
  "DATABASE_SSL",
  "JWT_PUBLIC_KEY",
  "AUDIT_CHECKPOINT_PUBLIC_KEY",
  "ENCRYPTION_KEY_REFERENCE"
];

const PROTECTED_ENTRIES = [
  ".env",
  ".env.*",
  "secure-identity/"
];

function readFile(relativePath: string): string {
  const filePath = path.join(ROOT, relativePath);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Required file is missing: ${relativePath}`);
  }

  return fs.readFileSync(filePath, "utf8");
}

function extractVariables(contents: string): Set<string> {
  const variables = new Set<string>();

  for (const line of contents.split(/\r?\n/)) {
    const trimmed = line.trim();

    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const match = trimmed.match(
      /^(?:export\s+)?([A-Z][A-Z0-9_]*)\s*=/
    );

    if (match) {
      variables.add(match[1]);
    }
  }

  return variables;
}

function extractIgnoreEntries(contents: string): Set<string> {
  return new Set(
    contents
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line.length > 0 && !line.startsWith("#"))
  );
}

describe("BEAST 3.0 environment consistency", () => {
  it("provides an example environment file", () => {
    expect(
      fs.existsSync(path.join(ROOT, ".env.example"))
    ).toBe(true);
  });

  it("documents required environment variables", () => {
    const contents = readFile(".env.example");
    const declared = extractVariables(contents);

    for (const variable of REQUIRED_VARIABLES) {
      expect(
        declared.has(variable),
        `${variable} must be documented`
      ).toBe(true);
    }
  });

  it("protects local environment and identity files", () => {
    const contents = readFile(".gitignore");
    const ignored = extractIgnoreEntries(contents);

    for (const entry of PROTECTED_ENTRIES) {
      expect(
        ignored.has(entry),
        `${entry} must be protected by .gitignore`
      ).toBe(true);
    }
  });

  it("does not require private signing keys in the example file", () => {
    const contents = readFile(".env.example");
    const declared = extractVariables(contents);

    expect(declared.has("JWT_PRIVATE_KEY")).toBe(false);
    expect(declared.has("GITHUB_PRIVATE_KEY")).toBe(false);
  });

  it("does not contain obvious populated secrets in example values", () => {
    const contents = readFile(".env.example");

    const secretAssignments = contents
      .split(/\r?\n/)
      .filter(line =>
        /^(?:export\s+)?(?:JWT_PRIVATE_KEY|GITHUB_PRIVATE_KEY|WEBHOOK_SECRET|ENCRYPTION_KEY)=/i
          .test(line.trim())
      );

    for (const assignment of secretAssignments) {
      const value = assignment.slice(
        assignment.indexOf("=") + 1
      ).trim();

      expect(
        value === "" ||
        value === '""' ||
        value === "''" ||
        value.startsWith("${") ||
        /placeholder|replace|example|your[_-]/i.test(value)
      ).toBe(true);
    }
  });

  it("documents the production database SSL requirement", () => {
    const contents = readFile("scripts/production-readiness.ts");

    expect(contents).toContain("DATABASE_SSL");
  });
});
