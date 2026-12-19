
import fs from "node:fs";
import path from "node:path";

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

const ROOT = process.cwd();

function checkFile(relativePath: string): boolean {
  return fs.existsSync(path.join(ROOT, relativePath));
}

function readJson(relativePath: string): unknown {
  const absolutePath = path.join(ROOT, relativePath);

  if (!fs.existsSync(absolutePath)) {
    throw new Error(`${relativePath} does not exist.`);
  }

  return JSON.parse(
    fs.readFileSync(absolutePath, "utf8")
  );
}

function isRecord(
  value: unknown
): value is Record<string, unknown> {
  return typeof value === "object"
    && value !== null
    && !Array.isArray(value);
}

function validateBuildConfiguration(): BuildValidationReport {
  const checks: ValidationCheck[] = [];

  function addCheck(
    name: string,
    passed: boolean,
    message: string
  ): void {
    checks.push({
      name,
      passed,
      message
    });
  }

  let packageJson: Record<string, unknown> | null = null;

  try {
    const parsed = readJson("package.json");

    if (isRecord(parsed)) {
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
        "package.json must contain a JSON object."
      );
    }
  } catch (error) {
    addCheck(
      "Package configuration",
      false,
      error instanceof Error ? error.message : String(error)
    );
  }

  addCheck(
    "TypeScript configuration",
    checkFile("tsconfig.json"),
    checkFile("tsconfig.json")
      ? "tsconfig.json exists."
      : "tsconfig.json is missing."
  );

  if (packageJson) {
    const dependencies = isRecord(packageJson.dependencies)
      ? packageJson.dependencies
      : {};

    const devDependencies = isRecord(packageJson.devDependencies)
      ? packageJson.devDependencies
      : {};

    const hasTypeScript =
      typeof dependencies.typescript === "string"
      || typeof devDependencies.typescript === "string";

    addCheck(
      "TypeScript dependency",
      hasTypeScript,
      hasTypeScript
        ? "TypeScript is declared."
        : "TypeScript is not declared in dependencies."
    );

    const scripts = isRecord(packageJson.scripts)
      ? packageJson.scripts
      : {};

    const hasBuildScript =
      typeof scripts.build === "string";

    addCheck(
      "Build script",
      hasBuildScript,
      hasBuildScript
        ? "A build script is defined."
        : "package.json does not define a build script."
    );

    const hasTypeCheckScript =
      typeof scripts.typecheck === "string"
      || typeof scripts["type-check"] === "string";

    addCheck(
      "Type-check script",
      hasTypeCheckScript,
      hasTypeCheckScript
        ? "A type-check script is defined."
        : "No dedicated type-check script is defined."
    );
  }

  if (checkFile("tsconfig.json")) {
    try {
      const parsed = readJson("tsconfig.json");

      if (!isRecord(parsed)) {
        throw new Error("tsconfig.json must contain an object.");
      }

      const compilerOptions = isRecord(parsed.compilerOptions)
        ? parsed.compilerOptions
        : {};

      const rootDir =
        typeof compilerOptions.rootDir === "string"
          ? compilerOptions.rootDir
          : "src";

      const entryPoint = path.join(ROOT, rootDir, "index.ts");

      addCheck(
        "TypeScript entry point",
        fs.existsSync(entryPoint),
        fs.existsSync(entryPoint)
          ? `${rootDir}/index.ts exists.`
          : `${rootDir}/index.ts is missing.`
      );
    } catch (error) {
      addCheck(
        "TypeScript configuration validity",
        false,
        error instanceof Error ? error.message : String(error)
      );
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    repositoryRoot: ROOT,
    passed: checks.every((check) => check.passed),
    checks
  };
}

function main(): void {
  try {
    const report = validateBuildConfiguration();

    const reportsDirectory = path.join(ROOT, "reports");

    fs.mkdirSync(reportsDirectory, {
      recursive: true
    });

    const outputPath = path.join(
      reportsDirectory,
      "build-validation.json"
    );

    fs.writeFileSync(
      outputPath,
      JSON.stringify(report, null, 2),
      "utf8"
    );

    for (const check of report.checks) {
      console.log(
        `${check.passed ? "PASS" : "FAIL"}: ${check.name} — ${check.message}`
      );
    }

    console.log(`Report written to ${outputPath}`);

    if (!report.passed) {
      process.exitCode = 1;
    }
  } catch (error) {
    console.error("Build validation failed:", error);
    process.exitCode = 1;
  }
}

main();
