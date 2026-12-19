
import fs from "node:fs";
import path from "node:path";

export type BuildValidationIssue = {
  code: string;
  message: string;
  severity: "error" | "warning";
  file?: string;
};

export type BuildValidationOptions = {
  packageFile?: string;
  tsconfigFile?: string;
  sourceDirectory?: string;
  requiredSourceFiles?: string[];
};

export type BuildValidationResult = {
  valid: boolean;
  repositoryRoot: string;
  checkedAt: string;
  packageFileFound: boolean;
  tsconfigFound: boolean;
  typescriptDependencyFound: boolean;
  buildScriptFound: boolean;
  typecheckScriptFound: boolean;
  sourceFilesFound: string[];
  sourceFilesMissing: string[];
  issues: BuildValidationIssue[];
};

function readJsonFile(filePath: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function hasCommand(
  scripts: Record<string, unknown>,
  names: string[]
): boolean {
  return names.some(
    (name) =>
      typeof scripts[name] === "string" &&
      (scripts[name] as string).trim().length > 0
  );
}

export function validateBuildConfiguration(
  repositoryRoot: string,
  options: BuildValidationOptions = {}
): BuildValidationResult {
  const root = path.resolve(repositoryRoot);

  const packageFile = options.packageFile ?? "package.json";
  const tsconfigFile = options.tsconfigFile ?? "tsconfig.json";
  const sourceDirectory = options.sourceDirectory ?? "src";

  const requiredSourceFiles = options.requiredSourceFiles ?? [
    path.join(sourceDirectory, "index.ts")
  ];

  const issues: BuildValidationIssue[] = [];

  const packagePath = path.join(root, packageFile);
  const tsconfigPath = path.join(root, tsconfigFile);

  const packageFileFound = fs.existsSync(packagePath);
  const tsconfigFound = fs.existsSync(tsconfigPath);

  if (!packageFileFound) {
    issues.push({
      code: "PACKAGE_FILE_MISSING",
      message: `Required package file was not found: ${packageFile}`,
      severity: "error",
      file: packageFile
    });
  }

  if (!tsconfigFound) {
    issues.push({
      code: "TSCONFIG_MISSING",
      message: `TypeScript configuration was not found: ${tsconfigFile}`,
      severity: "error",
      file: tsconfigFile
    });
  }

  let packageData: Record<string, unknown> = {};

  if (packageFileFound) {
    const parsed = readJsonFile(packagePath);

    if (!isRecord(parsed)) {
      issues.push({
        code: "PACKAGE_JSON_INVALID",
        message: "The package file could not be parsed as valid JSON.",
        severity: "error",
        file: packageFile
      });
    } else {
      packageData = parsed;
    }
  }

  if (tsconfigFound) {
    const parsed = readJsonFile(tsconfigPath);

    if (!isRecord(parsed)) {
      issues.push({
        code: "TSCONFIG_JSON_INVALID",
        message:
          "The TypeScript configuration could not be parsed as strict JSON. JSONC comments and trailing commas are not supported by this preliminary validator.",
        severity: "warning",
        file: tsconfigFile
      });
    }
  }

  const dependencies = isRecord(packageData.dependencies)
    ? packageData.dependencies
    : {};

  const devDependencies = isRecord(packageData.devDependencies)
    ? packageData.devDependencies
    : {};

  const typescriptDependencyFound =
    typeof dependencies.typescript === "string" ||
    typeof devDependencies.typescript === "string";

  if (packageFileFound && !typescriptDependencyFound) {
    issues.push({
      code: "TYPESCRIPT_DEPENDENCY_MISSING",
      message: "TypeScript is not listed in dependencies or devDependencies.",
      severity: "error",
      file: packageFile
    });
  }

  const scripts = isRecord(packageData.scripts)
    ? packageData.scripts
    : {};

  const buildScriptFound = hasCommand(scripts, ["build"]);
  const typecheckScriptFound = hasCommand(scripts, [
    "typecheck",
    "type-check",
    "check:types"
  ]);

  if (packageFileFound && !buildScriptFound) {
    issues.push({
      code: "BUILD_SCRIPT_MISSING",
      message: "No non-empty build script was found in package.json.",
      severity: "error",
      file: packageFile
    });
  }

  if (packageFileFound && !typecheckScriptFound) {
    issues.push({
      code: "TYPECHECK_SCRIPT_MISSING",
      message:
        "No type-check script was found. Expected typecheck, type-check, or check:types.",
      severity: "warning",
      file: packageFile
    });
  }

  const sourceFilesFound: string[] = [];
  const sourceFilesMissing: string[] = [];

  for (const relativeFile of requiredSourceFiles) {
    const absoluteFile = path.resolve(root, relativeFile);

    if (!absoluteFile.startsWith(`${root}${path.sep}`) && absoluteFile !== root) {
      issues.push({
        code: "SOURCE_PATH_OUTSIDE_REPOSITORY",
        message: `Source path must remain inside the repository: ${relativeFile}`,
        severity: "error",
        file: relativeFile
      });
      sourceFilesMissing.push(relativeFile);
      continue;
    }

    if (
      fs.existsSync(absoluteFile) &&
      fs.statSync(absoluteFile).isFile()
    ) {
      sourceFilesFound.push(relativeFile);
    } else {
      sourceFilesMissing.push(relativeFile);
      issues.push({
        code: "SOURCE_FILE_MISSING",
        message: `Expected source file was not found: ${relativeFile}`,
        severity: "error",
        file: relativeFile
      });
    }
  }

  const valid = !issues.some((issue) => issue.severity === "error");

  return {
    valid,
    repositoryRoot: root,
    checkedAt: new Date().toISOString(),
    packageFileFound,
    tsconfigFound,
    typescriptDependencyFound,
    buildScriptFound,
    typecheckScriptFound,
    sourceFilesFound,
    sourceFilesMissing,
    issues
  };
}
