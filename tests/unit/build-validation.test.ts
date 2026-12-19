
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterEach,
  describe,
  expect,
  it
} from "vitest";

interface ValidationCheck {
  name: string;
  passed: boolean;
  message: string;
}

interface BuildValidationReport {
  generatedAt: string;
  repositoryRoot: string;
  passed: boolean;
  checks: ValidationCheck[];
}

const temporaryDirectories: string[] = [];

function createRepository(): string {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "beast3-build-test-")
  );

  temporaryDirectories.push(root);

  return root;
}

function writeJson(
  root: string,
  relativePath: string,
  value: unknown
): void {
  const destination = path.join(root, relativePath);

  fs.mkdirSync(path.dirname(destination), {
    recursive: true
  });

  fs.writeFileSync(
    destination,
    JSON.stringify(value, null, 2),
    "utf8"
  );
}

function validateBuildConfiguration(
  root: string
): BuildValidationReport {
  const checks: ValidationCheck[] = [];

  function addCheck(
    name: string,
    passed: boolean,
    message: string
  ): void {
    checks.push({ name, passed, message });
  }

  let packageJson: Record<string, unknown> | null = null;

  try {
    const parsed = JSON.parse(
      fs.readFileSync(path.join(root, "package.json"), "utf8")
    );

    if (
      typeof parsed === "object"
      && parsed !== null
      && !Array.isArray(parsed)
    ) {
      packageJson = parsed;
      addCheck(
        "Package configuration",
        true,
        "package.json is valid JSON."
      );
    } else {
      addCheck(
        "Package configuration",
        false,
        "package.json must contain an object."
      );
    }
  } catch {
    addCheck(
      "Package configuration",
      false,
      "package.json is missing or invalid."
    );
  }

  const tsconfigPath = path.join(root, "tsconfig.json");
  const hasTsconfig = fs.existsSync(tsconfigPath);

  addCheck(
    "TypeScript configuration",
    hasTsconfig,
    hasTsconfig ? "tsconfig.json exists." : "tsconfig.json is missing."
  );

  if (packageJson) {
    const dependencies =
      typeof packageJson.dependencies === "object"
      && packageJson.dependencies !== null
      ? packageJson.dependencies as Record<string, unknown>
      : {};

    const devDependencies =
      typeof packageJson.devDependencies === "object"
      && packageJson.devDependencies !== null
      ? packageJson.devDependencies as Record<string, unknown>
      : {};

    const hasTypeScript =
      typeof dependencies.typescript === "string"
      || typeof devDependencies.typescript === "string";

    addCheck(
      "TypeScript dependency",
      hasTypeScript,
      hasTypeScript
        ? "TypeScript is declared."
        : "TypeScript is not declared."
    );

    const scripts =
      typeof packageJson.scripts === "object"
      && packageJson.scripts !== null
      ? packageJson.scripts as Record<string, unknown>
      : {};

    const hasBuildScript =
      typeof scripts.build === "string";

    addCheck(
      "Build script",
      hasBuildScript,
      hasBuildScript
        ? "Build script exists."
        : "Build script is missing."
    );

    const hasTypeCheckScript =
      typeof scripts.typecheck === "string"
      || typeof scripts["type-check"] === "string";

    addCheck(
      "Type-check script",
      hasTypeCheckScript,
      hasTypeCheckScript
        ? "Type-check script exists."
        : "Type-check script is missing."
    );
  }

  if (hasTsconfig) {
    try {
      const config = JSON.parse(
        fs.readFileSync(tsconfigPath, "utf8")
      );

      const rootDir =
        typeof config.compilerOptions?.rootDir === "string"
          ? config.compilerOptions.rootDir
          : "src";

      const entryPoint = path.join(
        root,
        rootDir,
        "index.ts"
      );

      const exists = fs.existsSync(entryPoint);

      addCheck(
        "TypeScript entry point",
        exists,
        exists
          ? `${rootDir}/index.ts exists.`
          : `${rootDir}/index.ts is missing.`
      );
    } catch {
      addCheck(
        "TypeScript configuration validity",
        false,
        "tsconfig.json is invalid."
      );
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    repositoryRoot: root,
    passed: checks.every((check) => check.passed),
    checks
  };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, {
      recursive: true,
      force: true
    });
  }
});

describe("Build configuration validation", () => {
  it("accepts a complete basic build configuration", () => {
    const root = createRepository();

    writeJson(root, "package.json", {
      dependencies: {
        typescript: "^5.0.0"
      },
      scripts: {
        build: "tsc",
        typecheck: "tsc --noEmit"
      }
    });

    writeJson(root, "tsconfig.json", {
      compilerOptions: {
        rootDir: "src"
      }
    });

    const entryPoint = path.join(root, "src", "index.ts");

    fs.mkdirSync(path.dirname(entryPoint), {
      recursive: true
    });

    fs.writeFileSync(entryPoint, "export {};", "utf8");

    const report = validateBuildConfiguration(root);

    expect(report.passed).toBe(true);
  });

  it("rejects a missing package.json", () => {
    const root = createRepository();

    const report = validateBuildConfiguration(root);

    expect(report.passed).toBe(false);

    expect(
      report.checks.some(
        (check) =>
          check.name === "Package configuration"
          && !check.passed
      )
    ).toBe(true);
  });

  it("rejects invalid package JSON", () => {
    const root = createRepository();

    fs.writeFileSync(
      path.join(root, "package.json"),
      "{ invalid json",
      "utf8"
    );

    const report = validateBuildConfiguration(root);

    expect(report.passed).toBe(false);
  });

  it("detects a missing TypeScript dependency", () => {
    const root = createRepository();

    writeJson(root, "package.json", {
      scripts: {
        build: "echo build",
        typecheck: "echo typecheck"
      }
    });

    writeJson(root, "tsconfig.json", {
      compilerOptions: {
        rootDir: "src"
      }
    });

    const report = validateBuildConfiguration(root);

    expect(
      report.checks.find(
        (check) => check.name === "TypeScript dependency"
      )?.passed
    ).toBe(false);
  });

  it("detects a missing build script", () => {
    const root = createRepository();

    writeJson(root, "package.json", {
      devDependencies: {
        typescript: "^5.0.0"
      },
      scripts: {
        typecheck: "tsc --noEmit"
      }
    });

    writeJson(root, "tsconfig.json", {});

    const report = validateBuildConfiguration(root);

    expect(
      report.checks.find(
        (check) => check.name === "Build script"
      )?.passed
    ).toBe(false);
  });

  it("detects a missing application entry point", () => {
    const root = createRepository();

    writeJson(root, "package.json", {
      devDependencies: {
        typescript: "^5.0.0"
      },
      scripts: {
        build: "tsc",
        typecheck: "tsc --noEmit"
      }
    });

    writeJson(root, "tsconfig.json", {
      compilerOptions: {
        rootDir: "src"
      }
    });

    const report = validateBuildConfiguration(root);

    expect(
      report.checks.find(
        (check) => check.name === "TypeScript entry point"
      )?.passed
    ).toBe(false);
  });

  it("rejects invalid TypeScript configuration JSON", () => {
    const root = createRepository();

    writeJson(root, "package.json", {
      devDependencies: {
        typescript: "^5.0.0"
      },
      scripts: {
        build: "tsc",
        typecheck: "tsc --noEmit"
      }
    });

    fs.writeFileSync(
      path.join(root, "tsconfig.json"),
      "{ invalid json",
      "utf8"
    );

    const report = validateBuildConfiguration(root);

    expect(report.passed).toBe(false);
  });
});
