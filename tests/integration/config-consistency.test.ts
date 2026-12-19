
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();
const CONFIG_DIR = path.join(ROOT, "config");

function loadConfig<T = Record<string, unknown>>(
  filename: string
): T {
  const filePath = path.join(CONFIG_DIR, filename);

  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing configuration file: ${filename}`);
  }

  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function isPlainObject(
  value: unknown
): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

describe("BEAST 3.0 configuration consistency", () => {
  const configFiles = [
    "executive-authority.json",
    "succession-policy.json",
    "approval-matrix.json",
    "spending-limits.json",
    "operating-hours.json",
    "repository-access.json",
    "emergency-policy.json"
  ];

  it("contains all required configuration files", () => {
    for (const filename of configFiles) {
      expect(
        fs.existsSync(path.join(CONFIG_DIR, filename)),
        `${filename} must exist`
      ).toBe(true);
    }
  });

  it("loads all configuration files as JSON objects", () => {
    for (const filename of configFiles) {
      const config = loadConfig(filename);

      expect(
        isPlainObject(config),
        `${filename} must contain a JSON object`
      ).toBe(true);
    }
  });

  it("keeps automatic approvals disabled by default", () => {
    const approval = loadConfig("approval-matrix.json");

    const enabledValues = Object.entries(approval)
      .filter(([key]) => /automatic.*approval/i.test(key))
      .map(([, value]) => value);

    for (const value of enabledValues) {
      expect(value).not.toBe(true);
    }
  });

  it("does not grant unlimited spending authority", () => {
    const spending = loadConfig("spending-limits.json");

    const serialized = JSON.stringify(spending).toLowerCase();

    expect(serialized).not.toContain("unlimited");
    expect(serialized).not.toContain("no_limit");
  });

  it("does not enable unrestricted emergency execution", () => {
    const emergency = loadConfig("emergency-policy.json");

    const serialized = JSON.stringify(emergency).toLowerCase();

    expect(serialized).not.toContain(
      '"unrestrictedexecution":true'
    );

    expect(serialized).not.toContain(
      '"bypassapproval":true'
    );
  });

  it("defines a repository access configuration", () => {
    const repository = loadConfig("repository-access.json");

    expect(isPlainObject(repository)).toBe(true);
    expect(Object.keys(repository).length).toBeGreaterThan(0);
  });

  it("defines an executive authority configuration", () => {
    const authority = loadConfig("executive-authority.json");

    expect(isPlainObject(authority)).toBe(true);
    expect(Object.keys(authority).length).toBeGreaterThan(0);
  });

  it("defines a succession configuration", () => {
    const succession = loadConfig("succession-policy.json");

    expect(isPlainObject(succession)).toBe(true);
    expect(Object.keys(succession).length).toBeGreaterThan(0);
  });
});
