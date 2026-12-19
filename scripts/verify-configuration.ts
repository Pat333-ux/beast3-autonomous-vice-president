
import { readFile } from "fs/promises";
import { resolve } from "path";

type JsonObject = Record<string, unknown>;

interface ValidationResult {
  file: string;
  valid: boolean;
  errors: string[];
  warnings: string[];
}

const CONFIG_FILES = [
  "executive-authority.json",
  "succession-policy.json",
  "approval-matrix.json",
  "spending-limits.json",
  "operating-hours.json",
  "repository-access.json",
  "emergency-policy.json"
];

function isObject(value: unknown): value is JsonObject {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function hasNonEmptyString(
  object: JsonObject,
  key: string
): boolean {
  return (
    typeof object[key] === "string" &&
    (object[key] as string).trim().length > 0
  );
}

function validateExecutiveAuthority(data: JsonObject): string[] {
  const errors: string[] = [];

  if (!hasNonEmptyString(data, "executiveOfficer")) {
    errors.push("Missing executiveOfficer.");
  }

  if (!hasNonEmptyString(data, "vicePresident")) {
    errors.push("Missing vicePresident.");
  }

  if (!Array.isArray(data.reservedActions)) {
    errors.push("reservedActions must be an array.");
  }

  return errors;
}

function validateSuccession(data: JsonObject): string[] {
  const errors: string[] = [];

  if (!Array.isArray(data.successionRules)) {
    errors.push("successionRules must be an array.");
  }

  if (data.automaticLegalSuccession === true) {
    errors.push(
      "Software configuration cannot independently establish legal succession."
    );
  }

  return errors;
}

function validateApprovalMatrix(data: JsonObject): string[] {
  const errors: string[] = [];

  if (data.automaticApprovalEnabled === true) {
    errors.push(
      "Automatic approval must remain disabled until independently authorized and tested."
    );
  }

  if (!hasNonEmptyString(data, "defaultDecision")) {
    errors.push("Missing defaultDecision.");
  }

  return errors;
}

function validateSpendingLimits(data: JsonObject): string[] {
  const errors: string[] = [];

  for (const [key, value] of Object.entries(data)) {
    if (
      typeof value === "number" &&
      (!Number.isFinite(value) || value < 0)
    ) {
      errors.push(`${key} must be a finite non-negative number.`);
    }
  }

  return errors;
}

function validateOperatingHours(data: JsonObject): string[] {
  const errors: string[] = [];

  if (!hasNonEmptyString(data, "defaultMode")) {
    errors.push("Missing defaultMode.");
  }

  if (data.defaultMode === "UNRESTRICTED_AUTONOMOUS") {
    errors.push(
      "Unrestricted autonomous operation is not an approved operating mode."
    );
  }

  return errors;
}

function validateRepositoryAccess(data: JsonObject): string[] {
  const errors: string[] = [];

  if (!Array.isArray(data.allowedOrganizations)) {
    errors.push("allowedOrganizations must be an array.");
  }

  if (!Array.isArray(data.allowedRepositories)) {
    errors.push("allowedRepositories must be an array.");
  }

  return errors;
}

function validateEmergencyPolicy(data: JsonObject): string[] {
  const errors: string[] = [];

  if (!hasNonEmptyString(data, "defaultResponse")) {
    errors.push("Missing defaultResponse.");
  }

  if (data.allowDestructiveAutomaticRecovery === true) {
    errors.push(
      "Destructive automatic recovery must not be enabled."
    );
  }

  return errors;
}

const validators: Record<
  string,
  (data: JsonObject) => string[]
> = {
  "executive-authority.json": validateExecutiveAuthority,
  "succession-policy.json": validateSuccession,
  "approval-matrix.json": validateApprovalMatrix,
  "spending-limits.json": validateSpendingLimits,
  "operating-hours.json": validateOperatingHours,
  "repository-access.json": validateRepositoryAccess,
  "emergency-policy.json": validateEmergencyPolicy
};

async function validateFile(file: string): Promise<ValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];

  try {
    const filePath = resolve(process.cwd(), "config", file);
    const contents = await readFile(filePath, "utf8");

    let parsed: unknown;

    try {
      parsed = JSON.parse(contents);
    } catch {
      errors.push("Configuration file contains invalid JSON.");

      return {
        file,
        valid: false,
        errors,
        warnings
      };
    }

    if (!isObject(parsed)) {
      errors.push("Configuration root must be a JSON object.");
    } else {
      errors.push(...validators[file](parsed));

      if (!hasNonEmptyString(parsed, "version")) {
        warnings.push(
          "Configuration has no version identifier."
        );
      }
    }
  } catch {
    errors.push("Configuration file could not be read.");
  }

  return {
    file,
    valid: errors.length === 0,
    errors,
    warnings
  };
}

async function main(): Promise<void> {
  const results: ValidationResult[] = [];

  for (const file of CONFIG_FILES) {
    results.push(await validateFile(file));
  }

  const failed = results.filter(result => !result.valid);
  const warningCount = results.reduce(
    (total, result) => total + result.warnings.length,
    0
  );

  for (const result of results) {
    const status = result.valid ? "PASS" : "FAIL";

    console.log(`[${status}] ${result.file}`);

    for (const error of result.errors) {
      console.error(`  ERROR: ${error}`);
    }

    for (const warning of result.warnings) {
      console.warn(`  WARNING: ${warning}`);
    }
  }

  console.log("");
  console.log(`Files checked: ${results.length}`);
  console.log(`Failed: ${failed.length}`);
  console.log(`Warnings: ${warningCount}`);

  if (failed.length > 0) {
    console.error(
      "Configuration verification failed. Deployment must stop."
    );

    process.exitCode = 1;
    return;
  }

  console.log(
    "Configuration structure verification completed successfully."
  );

  console.log(
    "This result does not establish legal authority or production readiness."
  );
}

void main().catch(error => {
  console.error(
    "Configuration verification encountered an unexpected error.",
    error instanceof Error ? error.message : "Unknown error"
  );

  process.exitCode = 1;
});
