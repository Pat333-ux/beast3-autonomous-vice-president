
import fs from "node:fs";
import path from "node:path";

type Severity = "PASS" | "WARNING" | "FAIL";

interface EnvironmentFinding {
  severity: Severity;
  variable: string;
  message: string;
}

const ROOT = process.cwd();
const findings: EnvironmentFinding[] = [];

const REQUIRED_VARIABLES = [
  "NODE_ENV",
  "PORT",
  "DATABASE_URL",
  "DATABASE_SSL",
  "JWT_PUBLIC_KEY",
  "AUDIT_CHECKPOINT_PUBLIC_KEY",
  "ENCRYPTION_KEY_REFERENCE"
];

const SENSITIVE_VARIABLES = [
  "DATABASE_URL",
  "JWT_PRIVATE_KEY",
  "GITHUB_PRIVATE_KEY",
  "WEBHOOK_SECRET",
  "ENCRYPTION_KEY"
];

function addFinding(
  severity: Severity,
  variable: string,
  message: string
): void {
  findings.push({ severity, variable, message });
}

function readExampleEnvironment(): string {
  const examplePath = path.join(ROOT, ".env.example");

  if (!fs.existsSync(examplePath)) {
    addFinding(
      "FAIL",
      ".env.example",
      "Example environment file is missing."
    );

    return "";
  }

  return fs.readFileSync(examplePath, "utf8");
}

function extractDeclaredVariables(contents: string): Set<string> {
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

function checkRequiredVariables(
  declared: Set<string>
): void {
  for (const variable of REQUIRED_VARIABLES) {
    if (declared.has(variable)) {
      addFinding(
        "PASS",
        variable,
        "Required variable is documented."
      );
    } else {
      addFinding(
        "WARNING",
        variable,
        "Required variable is not declared in .env.example."
      );
    }
  }
}

function checkSensitiveVariables(
  declared: Set<string>
): void {
  for (const variable of SENSITIVE_VARIABLES) {
    if (declared.has(variable)) {
      addFinding(
        "PASS",
        variable,
        "Sensitive variable is documented by name."
      );
    }
  }
}

function checkLocalEnvironment(): void {
  const localEnvPath = path.join(ROOT, ".env");

  if (!fs.existsSync(localEnvPath)) {
    addFinding(
      "PASS",
      ".env",
      "No local .env file is present. No local secrets were inspected."
    );

    return;
  }

  const contents = fs.readFileSync(localEnvPath, "utf8");
  const declared = extractDeclaredVariables(contents);

  for (const variable of SENSITIVE_VARIABLES) {
    if (declared.has(variable)) {
      addFinding(
        "WARNING",
        variable,
        "Sensitive variable exists locally. Confirm it is stored securely."
      );
    }
  }
}

function checkGitIgnore(): void {
  const ignorePath = path.join(ROOT, ".gitignore");

  if (!fs.existsSync(ignorePath)) {
    addFinding(
      "FAIL",
      ".gitignore",
      "Git ignore file is missing."
    );

    return;
  }

  const contents = fs.readFileSync(ignorePath, "utf8");

  for (const entry of [".env", ".env.*", "secure-identity/"]) {
    if (contents.split(/\r?\n/).some(line => line.trim() === entry)) {
      addFinding(
        "PASS",
        entry,
        "Sensitive file or directory is listed in .gitignore."
      );
    } else {
      addFinding(
        "WARNING",
        entry,
        "Add this entry to .gitignore where appropriate."
      );
    }
  }
}

function checkProductionSafety(): void {
  if (process.env.NODE_ENV !== "production") {
    addFinding(
      "PASS",
      "NODE_ENV",
      "Production-only checks were not applied."
    );

    return;
  }

  if (process.env.DATABASE_SSL !== "true") {
    addFinding(
      "FAIL",
      "DATABASE_SSL",
      "Production database SSL must be enabled."
    );
  }

  for (const variable of [
    "DATABASE_URL",
    "JWT_PUBLIC_KEY",
    "AUDIT_CHECKPOINT_PUBLIC_KEY",
    "ENCRYPTION_KEY_REFERENCE"
  ]) {
    if (!process.env[variable]?.trim()) {
      addFinding(
        "FAIL",
        variable,
        "Required production environment variable is missing."
      );
    }
  }
}

function printReport(): void {
  const passed = findings.filter(
    item => item.severity === "PASS"
  ).length;

  const warnings = findings.filter(
    item => item.severity === "WARNING"
  ).length;

  const failed = findings.filter(
    item => item.severity === "FAIL"
  ).length;

  console.log("\nBEAST 3.0 ENVIRONMENT CONSISTENCY AUDIT");
  console.log("========================================");

  for (const finding of findings) {
    console.log(
      `[${finding.severity}] ${finding.variable}: ${finding.message}`
    );
  }

  console.log("\nSUMMARY");
  console.log(`Passed: ${passed}`);
  console.log(`Warnings: ${warnings}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log("\nRESULT: ENVIRONMENT AUDIT FAILED");
    process.exitCode = 1;
  } else if (warnings > 0) {
    console.log("\nRESULT: REVIEW WARNINGS");
  } else {
    console.log("\nRESULT: DOCUMENTED CHECKS PASSED");
  }

  console.log(
    "\nThis audit checks variable documentation and selected " +
    "runtime settings. It does not validate secret strength, " +
    "key ownership, or production infrastructure."
  );
}

function main(): void {
  const example = readExampleEnvironment();
  const declared = extractDeclaredVariables(example);

  checkRequiredVariables(declared);
  checkSensitiveVariables(declared);
  checkLocalEnvironment();
  checkGitIgnore();
  checkProductionSafety();
  printReport();
}

main();
