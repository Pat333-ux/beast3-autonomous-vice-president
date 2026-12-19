
# Phase 3 Validation Execution Guide

## 1. Purpose

This guide defines the procedure for executing and documenting the Phase 3 repository validation work for the BEAST 3.0 Autonomous Vice President Engine.

The objective is to identify repository structure problems, build configuration gaps, missing source files, integration inconsistencies, and other implementation risks before production deployment.

Creating validation tools does not establish that a repository has passed validation. Results must be generated, reviewed, and retained as evidence.

## 2. Validation Components

Phase 3 provides the following validation components:

| Component | Purpose |
|---|---|
| Repository inventory | Records repository files, directories, and file characteristics. |
| Repository validator | Provides reusable repository inspection logic. |
| Build validation | Inspects TypeScript build configuration and required source files. |
| Build validator | Provides reusable build-validation logic. |
| Automated unit tests | Exercise the reusable validation modules. |
| Validation reports | Preserve machine-readable results for review. |

Additional integration and security validation must be completed as separate workstreams.

## 3. Prerequisites

Before running the validation commands, confirm:

- Node.js is installed.
- npm is available.
- Repository dependencies are installed.
- TypeScript is listed in the project dependencies.
- Vitest is installed if the unit tests use Vitest.
- The repository contains its expected configuration files.
- The operator has permission to write to the repository report directory.

Install dependencies when a valid package-lock.json is present:

    npm ci

If no package-lock.json exists, review the package configuration before installing dependencies with:

    npm install

Do not commit generated dependency directories.

## 4. Run Unit Tests

Execute the unit test suite using the configured package script:

    npm test

If the repository uses Vitest directly:

    npx vitest run

Run the relevant validation tests individually:

    npx vitest run tests/unit/repository-validator.test.ts

    npx vitest run tests/unit/build-validation.test.ts

Record the actual command, date, result, and any failure output.

A test file existing in the repository does not establish that the test has passed.

## 5. Run Repository Inventory

Execute the repository inventory script using the project's configured TypeScript runner.

Example:

    npx tsx scripts/repository-inventory.ts

The script is expected to generate:

    reports/repository-inventory.json

Review the report for:

- Expected project directories.
- Missing required files.
- Unexpected files.
- Generated artifacts.
- Accidental inclusion of secrets or local-only files.
- Unusual repository growth.

Confirm that generated reports do not contain credentials, private keys, personal information, or other restricted data.

## 6. Run Build Configuration Validation

Execute:

    npx tsx scripts/build-validation.ts

Expected report:

    reports/build-validation.json

Review these fields:

- valid
- packageFileFound
- tsconfigFound
- typescriptDependencyFound
- buildScriptFound
- typecheckScriptFound
- sourceFilesFound
- sourceFilesMissing
- issues

An error-level finding means the preliminary build configuration validation has failed.

A warning must be reviewed and either corrected or formally accepted with a documented reason.

## 7. Perform an Actual TypeScript Build

The build validator checks configuration. It does not compile the application.

Run the project's actual build command:

    npm run build

If the project has a type-check command:

    npm run typecheck

Capture the complete terminal output.

Do not mark the build successful unless the command completes successfully and the exit code is zero.

## 8. Review Validation Findings

Classify each finding:

### Critical

A finding that creates an immediate security, privacy, authorization, or data-integrity risk.

Examples:
- Exposed private keys.
- Unauthorized access to protected operations.
- Unprotected sensitive data.
- Broken audit integrity.

### High

A finding that prevents a core system capability from functioning reliably.

Examples:
- Missing required modules.
- Failed database integration.
- Broken authentication integration.
- Build failures in essential components.

### Moderate

A finding that affects reliability, maintainability, or operational consistency.

Examples:
- Missing automated tests.
- Inconsistent configuration.
- Incomplete documentation.
- Missing monitoring.

### Low

A finding with limited operational impact.

Examples:
- Minor naming inconsistencies.
- Nonessential documentation improvements.
- Formatting issues.

Severity must be assigned based on verified evidence, not assumptions.

## 9. Corrective Action Process

For every confirmed finding:

1. Assign a unique finding ID.
2. Record the affected file or component.
3. Describe the observed behavior.
4. Attach relevant test output or other evidence.
5. Assign a severity.
6. Identify the responsible reviewer.
7. Define the corrective action.
8. Re-run the affected validation.
9. Record the new result.
10. Close the finding only after evidence supports closure.

Do not delete failed reports to make the repository appear compliant.

Preserve historical evidence where appropriate.

## 10. Validation Evidence Record

For every execution, record:

- Repository name.
- Repository revision or commit hash.
- Execution date and time.
- Operator or responsible reviewer.
- Command executed.
- Exit code.
- Report location.
- Findings.
- Corrective actions.
- Reviewer approval.

Use the following status values:

| Status | Meaning |
|---|---|
| NOT RUN | No execution evidence exists. |
| PASSED | The specified validation completed successfully. |
| FAILED | The validation identified a failure. |
| BLOCKED | Execution could not be completed. |
| UNDER REVIEW | Results require human examination. |
| ACCEPTED WITH RISK | An authorized reviewer accepted a documented risk. |

## 11. Production Readiness Gate

Phase 3 validation alone does not authorize production deployment.

Before production approval, the organization must separately verify:

- Application build and runtime behavior.
- Database migrations and recovery procedures.
- Authentication and authorization enforcement.
- Human approval and delegation boundaries.
- Audit-event integrity.
- Encryption and secret management.
- Privacy and compliance controls.
- External integration behavior.
- Monitoring and incident response.
- Backup and restore procedures.
- Independent security review.
- Authorized human approval.

Financial, legal, ownership, constitutional, and reserved governance decisions must remain subject to appropriate human authorization.

## 12. Reporting

The Phase 3 validation report should summarize:

1. Scope of the inspection.
2. Repository revision examined.
3. Commands executed.
4. Test results.
5. Build results.
6. Configuration findings.
7. Security and privacy observations.
8. Open corrective actions.
9. Accepted risks.
10. Final reviewer determination.

Never describe a validation as completed when its tools have merely been created.

## 13. Governance and Accountability

Validation results are technical evidence.

They do not independently establish legal authority, regulatory compliance, organizational approval, or the correctness of a governance decision.

A designated human reviewer must examine the evidence and approve any production-readiness determination within their authorized responsibilities.

## 14. Phase 3 Completion Criteria

The Phase 3 implementation is complete when:

- The validation plan exists.
- Repository inventory tooling exists.
- Reusable repository validation exists.
- Build validation tooling exists.
- Reusable build validation exists.
- Automated tests are prepared.
- Scripts use the shared validation modules.
- Execution instructions are documented.

Operational validation remains pending until the tools are executed against the actual repository and their results are reviewed.

---

**Document:** Phase 3 Validation Execution Guide  
**System:** BEAST 3.0 Autonomous Vice President Engine  
**Classification:** Internal Technical Governance Documentation  
**Status:** Implementation guide
