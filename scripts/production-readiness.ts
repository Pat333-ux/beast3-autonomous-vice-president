
import { existsSync } from "fs";
import { resolve } from "path";
import { Pool } from "pg";

type CheckStatus = "PASS" | "FAIL" | "WARNING";

interface ReadinessCheck {
  name: string;
  status: CheckStatus;
  message: string;
}

const checks: ReadinessCheck[] = [];

function record(
  name: string,
  status: CheckStatus,
  message: string
): void {
  checks.push({ name, status, message });
}

function checkEnvironment(): void {
  const required = [
    "DATABASE_URL",
    "JWT_ISSUER",
    "JWT_AUDIENCE",
    "NODE_ENV"
  ];

  for (const key of required) {
    const value = process.env[key];

    if (!value || value.trim().length === 0) {
      record(
        `Environment: ${key}`,
        "FAIL",
        "Required environment variable is missing."
      );
    } else {
      record(
        `Environment: ${key}`,
        "PASS",
        "Required environment variable is present."
      );
    }
  }

  if (process.env.NODE_ENV !== "production") {
    record(
      "Runtime environment",
      "WARNING",
      "NODE_ENV is not production."
    );
  }

  if (process.env.DATABASE_SSL !== "true") {
    record(
      "Database transport security",
      "FAIL",
      "Production database SSL must be explicitly enabled."
    );
  } else {
    record(
      "Database transport security",
      "PASS",
      "Database SSL is explicitly enabled."
    );
  }
}

function checkConfigurationFiles(): void {
  const requiredFiles = [
    "config/executive-authority.json",
    "config/succession-policy.json",
    "config/approval-matrix.json",
    "config/spending-limits.json",
    "config/operating-hours.json",
    "config/repository-access.json",
    "config/emergency-policy.json"
  ];

  for (const file of requiredFiles) {
    const filePath = resolve(process.cwd(), file);

    record(
      `Configuration: ${file}`,
      existsSync(filePath) ? "PASS" : "FAIL",
      existsSync(filePath)
        ? "Configuration file exists."
        : "Required configuration file is missing."
    );
  }
}

function checkSecuritySettings(): void {
  const required = [
    "JWT_PUBLIC_KEY",
    "AUDIT_CHECKPOINT_PUBLIC_KEY",
    "ENCRYPTION_KEY_REFERENCE"
  ];

  for (const key of required) {
    const value = process.env[key];

    record(
      `Security setting: ${key}`,
      value && value.trim().length > 0 ? "PASS" : "FAIL",
      value && value.trim().length > 0
        ? "Security configuration reference is present."
        : "Required security configuration is missing."
    );
  }

  if (process.env.AUTOMATIC_APPROVAL_ENABLED === "true") {
    record(
      "Automatic approvals",
      "FAIL",
      "Automatic approvals must remain disabled until separately authorized and validated."
    );
  } else {
    record(
      "Automatic approvals",
      "PASS",
      "Automatic approvals are not enabled by this environment setting."
    );
  }

  if (process.env.DESTRUCTIVE_AUTOMATION_ENABLED === "true") {
    record(
      "Destructive automation",
      "FAIL",
      "Destructive automation is not permitted by this readiness profile."
    );
  } else {
    record(
      "Destructive automation",
      "PASS",
      "Destructive automation is not enabled."
    );
  }
}

async function checkDatabase(): Promise<void> {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    record(
      "Database connectivity",
      "FAIL",
      "DATABASE_URL is unavailable."
    );

    return;
  }

  const pool = new Pool({
    connectionString,
    ssl:
      process.env.DATABASE_SSL === "true"
        ? { rejectUnauthorized: true }
        : false,
    connectionTimeoutMillis: 5000,
    max: 1
  });

  try {
    await pool.query("SELECT 1");

    record(
      "Database connectivity",
      "PASS",
      "Database connection test succeeded."
    );
  } catch {
    record(
      "Database connectivity",
      "FAIL",
      "Database connection test failed."
    );
  } finally {
    await pool.end();
  }
}

function summarize(): void {
  const passed = checks.filter(check => check.status === "PASS").length;
  const failed = checks.filter(check => check.status === "FAIL").length;
  const warnings = checks.filter(
    check => check.status === "WARNING"
  ).length;

  console.log("\nBEAST 3.0 PRODUCTION READINESS");
  console.log("--------------------------------");

  for (const check of checks) {
    console.log(`[${check.status}] ${check.name}: ${check.message}`);
  }

  console.log("--------------------------------");
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Warnings: ${warnings}`);

  if (failed > 0) {
    console.error(
      "\nRESULT: NOT READY — deployment must be blocked."
    );

    process.exitCode = 1;
    return;
  }

  if (warnings > 0) {
    console.warn(
      "\nRESULT: CONDITIONAL — human review is required."
    );

    process.exitCode = 2;
    return;
  }

  console.log(
    "\nRESULT: CHECKS PASSED — independent production approval is still required."
  );
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV !== "production") {
    console.warn(
      "Production-readiness assessment is running outside production mode."
    );
  }

  checkEnvironment();
  checkConfigurationFiles();
  checkSecuritySettings();

  await checkDatabase();

  summarize();
}

void main().catch(error => {
  console.error(
    "Production-readiness assessment failed unexpectedly.",
    error instanceof Error ? error.message : "Unknown error"
  );

  process.exitCode = 1;
});
