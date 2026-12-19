
import fs from "node:fs";
import path from "node:path";

type AuditStatus = "PASS" | "FAIL" | "WARNING";

interface AuditFinding {
  status: AuditStatus;
  category: string;
  target: string;
  message: string;
}

const ROOT = process.cwd();

const REQUIRED_FILES = [
  "package.json",
  "tsconfig.json",
  ".env.example",
  ".gitignore",
  "database/schema.sql",
  "src/index.ts",
  "src/api/server.ts",
  "src/governance/authority-registry.ts",
  "src/governance/deterministic-policy-engine.ts",
  "src/approvals/approval-engine.ts",
  "src/cryptography/signature-verifier.ts",
  "src/audit/audit-engine.ts",
  "src/database/connection.ts",
  "scripts/database-migrate.ts",
  "scripts/create-executive-identity.ts",
  "docs/INTEGRATION_AUDIT_PLAN.md"
];

const REQUIRED_CONFIGS = [
  "config/executive-authority.json",
  "config/succession-policy.json",
  "config/approval-matrix.json",
  "config/spending-limits.json",
  "config/operating-hours.json",
  "config/repository-access.json",
  "config/emergency-policy.json"
];

const findings: AuditFinding[] = [];

function record(
  status: AuditStatus,
  category: string,
  target: string,
  message: string
): void {
  findings.push({ status, category, target, message });
}

function checkRequiredFiles(): void {
  for (const relativePath of REQUIRED_FILES) {
    const absolutePath = path.join(ROOT, relativePath);

    if (fs.existsSync(absolutePath) &&
        fs.statSync(absolutePath).isFile()) {
      record("PASS", "FILE", relativePath, "Required file exists.");
    } else {
      record("FAIL", "FILE", relativePath, "Required file is missing.");
    }
  }
}

function checkJsonConfiguration(): void {
  for (const relativePath of REQUIRED_CONFIGS) {
    const absolutePath = path.join(ROOT, relativePath);

    if (!fs.existsSync(absolutePath)) {
      record(
        "FAIL",
        "CONFIGURATION",
        relativePath,
        "Configuration file is missing."
      );
      continue;
    }

    try {
      const contents = fs.readFileSync(absolutePath, "utf8");
      JSON.parse(contents);

      record(
        "PASS",
        "CONFIGURATION",
        relativePath,
        "Configuration contains valid JSON."
      );
    } catch (error) {
      const message = error instanceof Error
        ? error.message
        : "Unknown JSON parsing error.";

      record(
        "FAIL",
        "CONFIGURATION",
        relativePath,
        `Configuration could not be parsed: ${message}`
      );
    }
  }
}

function checkPackageConfiguration(): void {
  const packagePath = path.join(ROOT, "package.json");

  if (!fs.existsSync(packagePath)) {
    record("FAIL", "PACKAGE", "package.json", "Package file is missing.");
    return;
  }

  try {
    const packageJson = JSON.parse(
      fs.readFileSync(packagePath, "utf8")
    );

    const scripts = packageJson.scripts ?? {};

    for (const scriptName of ["build", "test", "lint"]) {
      if (typeof scripts[scriptName] === "string") {
        record(
          "PASS",
          "PACKAGE",
          `scripts.${scriptName}`,
          "Package script is declared."
        );
      } else {
        record(
          "WARNING",
          "PACKAGE",
          `scripts.${scriptName}`,
          "Expected package script is not declared."
        );
      }
    }

    const dependencies = {
      ...packageJson.dependencies,
      ...packageJson.devDependencies
    };

    for (const dependency of ["typescript", "tsx"]) {
      if (dependencies[dependency]) {
        record(
          "PASS",
          "DEPENDENCY",
          dependency,
          "Required development dependency is declared."
        );
      } else {
        record(
          "WARNING",
          "DEPENDENCY",
          dependency,
          "Dependency declaration was not found."
        );
      }
    }
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Unknown package parsing error.";

    record(
      "FAIL",
      "PACKAGE",
      "package.json",
      `Package file could not be parsed: ${message}`
    );
  }
}

function checkDatabaseMigrations(): void {
  const migrationDirectory = path.join(ROOT, "database/migrations");

  if (!fs.existsSync(migrationDirectory)) {
    record(
      "WARNING",
      "DATABASE",
      "database/migrations",
      "Migration directory has not been created."
    );
    return;
  }

  const migrationFiles = fs.readdirSync(migrationDirectory)
    .filter(file => /^\d{3}_[a-z0-9_-]+\.sql$/i.test(file))
    .sort();

  if (migrationFiles.length === 0) {
    record(
      "WARNING",
      "DATABASE",
      "database/migrations",
      "No numbered SQL migration files were found."
    );
    return;
  }

  record(
    "PASS",
    "DATABASE",
    "database/migrations",
    `${migrationFiles.length} numbered migration file(s) found.`
  );
}

function checkGitIgnore(): void {
  const gitignorePath = path.join(ROOT, ".gitignore");

  if (!fs.existsSync(gitignorePath)) {
    record(
      "FAIL",
      "SECURITY",
      ".gitignore",
      "Git ignore file is missing."
    );
    return;
  }

  const contents = fs.readFileSync(gitignorePath, "utf8");

  if (/secure-identity\/?/.test(contents)) {
    record(
      "PASS",
      "SECURITY",
      ".gitignore",
      "Secure identity directory appears in ignore rules."
    );
  } else {
    record(
      "WARNING",
      "SECURITY",
      ".gitignore",
      "Add secure-identity/ to prevent accidental key-file commits."
    );
  }
}

function printSummary(): void {
  const counts = {
    PASS: findings.filter(item => item.status === "PASS").length,
    FAIL: findings.filter(item => item.status === "FAIL").length,
    WARNING: findings.filter(item => item.status === "WARNING").length
  };

  console.log("\nBEAST 3.0 REPOSITORY INTEGRATION AUDIT");
  console.log("======================================");

  for (const finding of findings) {
    console.log(
      `[${finding.status}] ${finding.category}: ` +
      `${finding.target} — ${finding.message}`
    );
  }

  console.log("\nAUDIT TOTALS");
  console.log(`Passed:   ${counts.PASS}`);
  console.log(`Failed:   ${counts.FAIL}`);
  console.log(`Warnings: ${counts.WARNING}`);

  if (counts.FAIL > 0) {
    console.log("\nRESULT: STRUCTURAL AUDIT FAILED");
    process.exitCode = 1;
  } else if (counts.WARNING > 0) {
    console.log("\nRESULT: REVIEW WARNINGS");
  } else {
    console.log("\nRESULT: STRUCTURAL CHECKS PASSED");
  }

  console.log(
    "\nNote: This script checks repository structure and selected " +
    "configuration files. It does not prove compilation, security, " +
    "authorization correctness, or production readiness."
  );
}

function main(): void {
  checkRequiredFiles();
  checkJsonConfiguration();
  checkPackageConfiguration();
  checkDatabaseMigrations();
  checkGitIgnore();
  printSummary();
}

main();
