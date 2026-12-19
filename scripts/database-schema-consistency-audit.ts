
import fs from "node:fs";
import path from "node:path";

type Status = "PASS" | "WARNING" | "FAIL";

interface Finding {
  status: Status;
  target: string;
  message: string;
}

const ROOT = process.cwd();
const SCHEMA_PATH = path.join(ROOT, "database/schema.sql");
const MIGRATIONS_PATH = path.join(ROOT, "database/migrations");

const findings: Finding[] = [];

function report(
  status: Status,
  target: string,
  message: string
): void {
  findings.push({ status, target, message });
}

function inspectSchema(): string {
  if (!fs.existsSync(SCHEMA_PATH)) {
    report("FAIL", "database/schema.sql", "Database schema is missing.");
    return "";
  }

  const schema = fs.readFileSync(SCHEMA_PATH, "utf8");

  if (schema.trim().length === 0) {
    report("FAIL", "database/schema.sql", "Database schema is empty.");
    return "";
  }

  report("PASS", "database/schema.sql", "Database schema exists.");

  if (/CREATE\s+TABLE/i.test(schema)) {
    report("PASS", "database/schema.sql", "Table definitions were found.");
  } else {
    report("WARNING", "database/schema.sql", "No table definitions detected.");
  }

  if (/CREATE\s+INDEX/i.test(schema)) {
    report("PASS", "database/schema.sql", "Index definitions were found.");
  } else {
    report("WARNING", "database/schema.sql", "No index definitions detected.");
  }

  return schema;
}

function inspectMigrationDirectory(): string[] {
  if (!fs.existsSync(MIGRATIONS_PATH)) {
    report(
      "WARNING",
      "database/migrations",
      "Migration directory does not exist yet."
    );

    return [];
  }

  const entries = fs.readdirSync(MIGRATIONS_PATH, {
    withFileTypes: true
  });

  const files = entries
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .sort();

  if (files.length === 0) {
    report(
      "WARNING",
      "database/migrations",
      "No migration files were found."
    );

    return [];
  }

  const migrationPattern = /^(\d{3})_[a-z0-9_-]+\.sql$/i;
  const migrationNumbers = new Set<string>();

  for (const filename of files) {
    const match = filename.match(migrationPattern);

    if (!match) {
      report(
        "FAIL",
        filename,
        "Migration filename does not follow the required naming convention."
      );
      continue;
    }

    const number = match[1];

    if (migrationNumbers.has(number)) {
      report(
        "FAIL",
        filename,
        `Duplicate migration number detected: ${number}.`
      );
    } else {
      migrationNumbers.add(number);

      report(
        "PASS",
        filename,
        "Migration filename follows the required convention."
      );
    }

    const filePath = path.join(MIGRATIONS_PATH, filename);
    const contents = fs.readFileSync(filePath, "utf8");

    if (contents.trim().length === 0) {
      report("FAIL", filename, "Migration file is empty.");
    }
  }

  const sortedNumbers = [...migrationNumbers].sort();

  for (let index = 1; index < sortedNumbers.length; index++) {
    const previous = Number(sortedNumbers[index - 1]);
    const current = Number(sortedNumbers[index]);

    if (current !== previous + 1) {
      report(
        "WARNING",
        "migration-sequence",
        `Migration sequence gap between ${previous} and ${current}.`
      );
    }
  }

  report(
    "PASS",
    "database/migrations",
    `${files.length} migration file(s) inspected.`
  );

  return files;
}

function inspectMigrationRunner(): void {
  const runnerPath = path.join(ROOT, "scripts/database-migrate.ts");

  if (!fs.existsSync(runnerPath)) {
    report(
      "FAIL",
      "scripts/database-migrate.ts",
      "Migration runner is missing."
    );
    return;
  }

  const runner = fs.readFileSync(runnerPath, "utf8");

  if (runner.includes("schema_migrations")) {
    report(
      "PASS",
      "database-migrate.ts",
      "Migration tracking table reference found."
    );
  } else {
    report(
      "WARNING",
      "database-migrate.ts",
      "Migration tracking table reference was not detected."
    );
  }

  if (/pg_advisory_lock/.test(runner)) {
    report(
      "PASS",
      "database-migrate.ts",
      "PostgreSQL advisory lock reference found."
    );
  } else {
    report(
      "WARNING",
      "database-migrate.ts",
      "Concurrent migration protection was not detected."
    );
  }
}

function inspectRepositoryDirectories(): void {
  const repositoryDirectory = path.join(
    ROOT,
    "src/database/repositories"
  );

  if (!fs.existsSync(repositoryDirectory)) {
    report(
      "FAIL",
      "src/database/repositories",
      "Database repository directory is missing."
    );
    return;
  }

  const repositoryFiles = fs.readdirSync(repositoryDirectory)
    .filter(file => file.endsWith(".ts"));

  if (repositoryFiles.length === 0) {
    report(
      "WARNING",
      "src/database/repositories",
      "No TypeScript repository files were found."
    );
  } else {
    report(
      "PASS",
      "src/database/repositories",
      `${repositoryFiles.length} repository file(s) found.`
    );
  }
}

function printSummary(): void {
  const passed = findings.filter(item => item.status === "PASS").length;
  const warnings = findings.filter(item => item.status === "WARNING").length;
  const failed = findings.filter(item => item.status === "FAIL").length;

  console.log("\nBEAST 3.0 DATABASE SCHEMA AUDIT");
  console.log("================================");

  for (const finding of findings) {
    console.log(
      `[${finding.status}] ${finding.target}: ${finding.message}`
    );
  }

  console.log("\nSUMMARY");
  console.log(`Passed: ${passed}`);
  console.log(`Warnings: ${warnings}`);
  console.log(`Failed: ${failed}`);

  if (failed > 0) {
    console.log("\nRESULT: DATABASE STRUCTURAL AUDIT FAILED");
    process.exitCode = 1;
  } else if (warnings > 0) {
    console.log("\nRESULT: DATABASE REVIEW REQUIRED");
  } else {
    console.log("\nRESULT: STRUCTURAL CHECKS PASSED");
  }

  console.log(
    "\nThis tool performs structural checks only. " +
    "It does not execute migrations or prove schema compatibility."
  );
}

function main(): void {
  inspectSchema();
  inspectMigrationDirectory();
  inspectMigrationRunner();
  inspectRepositoryDirectories();
  printSummary();
}

main();
