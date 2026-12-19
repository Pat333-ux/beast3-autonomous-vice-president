# Phase 9 — Automated Build Verification Script

**Repository:** `beast3-autonomous-vice-president`  
**Phase:** 9 — Integration Reconciliation and Automated Build Verification  
**Document:** Automated Build Verification Script  
**Status:** Build Verification Standard — Execution Pending

---

## 1. Purpose

This document defines the automated build verification process for the BEAST 3.0 Autonomous Vice President.

The objective is to establish a repeatable process that detects:

- Missing dependencies.
- Invalid TypeScript imports.
- Type errors.
- Missing source files.
- Database integration problems.
- Test failures.
- Configuration errors.
- Build failures.
- Packaging inconsistencies.

A successful build is necessary but does not independently establish security, governance compliance, or production readiness.

---

## 2. Verification Objectives

The verification process must establish whether:

1. The repository contains a valid package configuration.
2. Required dependencies can be installed.
3. TypeScript configuration is valid.
4. Source files compile.
5. Imports resolve.
6. Automated tests execute.
7. Database migration files are present.
8. Required configuration files are valid.
9. A production build can be generated.
10. Verification results can be preserved.

---

## 3. Required Repository Files

Before implementation, inspect whether these files already exist:

| File | Purpose |
|---|---|
| `package.json` | Project scripts and dependencies |
| `package-lock.json` | Reproducible npm dependency resolution |
| `tsconfig.json` | TypeScript compiler configuration |
| `.env.example` | Environment variable documentation |
| `.gitignore` | Generated-file exclusions |
| `scripts/` | Verification utilities |
| `tests/` | Automated tests |
| `.github/workflows/` | Continuous integration |

Do not create duplicate configuration files.

---

## 4. Recommended Package Scripts

The existing `package.json` must be inspected before modifying it.

The following scripts are recommended when the corresponding tools and configurations exist:

```json
{
  "scripts": {
    "typecheck": "tsc --noEmit",
    "build": "tsc",
    "test": "jest --runInBand",
    "verify": "npm run typecheck && npm test && npm run build"
  }
}
```

These commands are examples, not instructions to replace existing scripts blindly.

The actual test runner must be identified before selecting the test command.

---

## 5. Automated Verification Script

The following script is a proposed implementation for:

`scripts/verify-build.sh`

Before adding it, confirm that the path does not already exist.

```bash
#!/usr/bin/env bash

set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

FAILED=0

log() {
  printf '\n[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1"
}

fail() {
  printf '\n[FAIL] %s\n' "$1" >&2
  FAILED=1
}

run_check() {
  local description="$1"
  shift

  log "$description"

  if "$@"; then
    printf '[PASS] %s\n' "$description"
  else
    fail "$description"
  fi
}

log "BEAST 3.0 Autonomous Vice President build verification"

if [[ ! -f package.json ]]; then
  fail "package.json is missing"
  exit 1
fi

if [[ ! -f tsconfig.json ]]; then
  fail "tsconfig.json is missing"
  exit 1
fi

if [[ ! -d node_modules ]]; then
  log "Dependencies are not installed"

  if [[ -f package-lock.json ]]; then
    run_check "Install locked dependencies" npm ci
  else
    fail "package-lock.json is missing; reproducible installation is unavailable"
  fi
fi

if [[ "$FAILED" -ne 0 ]]; then
  log "Stopping because dependency installation failed"
  exit 1
fi

if ! node -e "require('./package.json')" >/dev/null 2>&1; then
  fail "package.json could not be loaded"
fi

if [[ "$FAILED" -ne 0 ]]; then
  exit 1
fi

if npm run | grep -qE '(^|[[:space:]])typecheck([[:space:]]|$)'; then
  run_check "TypeScript type checking" npm run typecheck
elif [[ -x node_modules/.bin/tsc ]]; then
  run_check "TypeScript type checking" ./node_modules/.bin/tsc --noEmit
else
  fail "No TypeScript type-check command is available"
fi

if [[ "$FAILED" -ne 0 ]]; then
  log "Stopping after type-check failure"
  exit 1
fi

if npm run | grep -qE '(^|[[:space:]])test([[:space:]]|$)'; then
  run_check "Automated tests" npm test -- --runInBand
else
  fail "No test script is configured"
fi

if [[ "$FAILED" -ne 0 ]]; then
  log "Stopping after test failure"
  exit 1
fi

if npm run | grep -qE '(^|[[:space:]])build([[:space:]]|$)'; then
  run_check "Production build" npm run build
else
  fail "No production build script is configured"
fi

if [[ "$FAILED" -ne 0 ]]; then
  log "Build verification failed"
  exit 1
fi

log "Build verification completed successfully"
printf '\n[PASS] All configured verification stages succeeded\n'
```

### Important implementation note

This script assumes npm and a compatible Node.js runtime.

Its test invocation uses a Jest-style `--runInBand` argument. If the repository uses another test runner, adapt that invocation before relying on the script.

The script does not provision a database, execute migrations, or verify external identity and authority providers. Those checks require separate integration-test configuration.

---

## 6. Script Execution Instructions

After creating the script:

```bash
chmod +x scripts/verify-build.sh
```

Run:

```bash
./scripts/verify-build.sh
```

The script must exit with:

- `0` when all configured checks pass.
- A nonzero status when any required check fails.

Do not treat an incomplete verification run as a successful build.

---

## 7. Required Environment

The verification environment should provide:

- A supported Node.js version.
- npm.
- Repository dependencies.
- TypeScript compiler.
- The configured test runner.
- Test environment variables.
- A disposable test database where integration tests require one.

Production credentials must never be used in automated test environments.

---

## 8. Verification Stages

| Stage | Required check | Evidence |
|---|---|---|
| 1 | Repository configuration | Configuration inspection |
| 2 | Dependency installation | Successful npm installation |
| 3 | Type checking | Compiler exit status |
| 4 | Unit tests | Test report |
| 5 | Integration tests | Integration report |
| 6 | Database tests | Migration and persistence evidence |
| 7 | Production build | Build output |
| 8 | Artifact inspection | Generated-file inventory |

Each stage must report its own result.

---

## 9. Build Failure Classification

Use consistent failure categories:

| Category | Description |
|---|---|
| `DEPENDENCY_FAILURE` | Package installation failed |
| `CONFIGURATION_FAILURE` | Project configuration invalid |
| `IMPORT_FAILURE` | Module or symbol could not be resolved |
| `TYPECHECK_FAILURE` | TypeScript compilation failed |
| `UNIT_TEST_FAILURE` | Unit tests failed |
| `INTEGRATION_TEST_FAILURE` | Integration tests failed |
| `DATABASE_FAILURE` | Database verification failed |
| `BUILD_FAILURE` | Production build failed |
| `ENVIRONMENT_FAILURE` | Required test environment unavailable |

Every failure should be linked to a remediation record.

---

## 10. Security Requirements

The verification script must not:

- Print secrets.
- Commit credentials.
- Connect to production databases.
- Execute privileged production actions.
- Disable authorization checks.
- Ignore failed tests.
- Convert failed checks into success.
- Automatically deploy unverified code.

Automated build success does not authorize deployment.

---

## 11. Evidence Retention

The CI environment should retain:

- Commit identifier.
- Branch name.
- Node.js version.
- npm version.
- Dependency installation result.
- Type-check result.
- Test result.
- Build result.
- Execution timestamp.
- Failure logs.

Avoid retaining sensitive test data or credentials in build artifacts.

---

## 12. Acceptance Criteria

The automated build verification process may be marked complete only when:

1. The script exists at the intended path.
2. It has executable permissions.
3. It validates required configuration.
4. Dependencies install reproducibly.
5. Type checking succeeds.
6. The configured tests execute.
7. The production build succeeds.
8. Failures produce nonzero exit codes.
9. Results are retained.
10. No production secrets are exposed.
11. CI can invoke the same verification process.
12. A successful run is supported by recorded evidence.

---

## 13. Phase 9 Completion Record

**Document:** Automated Build Verification Script  
**Phase:** 9  
**File:** 9 of 12  
**Script design:** Documented  
**Script implementation:** Pending repository creation  
**Dependency verification:** Pending  
**TypeScript verification:** Pending  
**Test execution:** Pending  
**Production build:** Pending  
**CI integration:** Pending  
**Production acceptance:** Not granted

**Next document:** Phase 9 Unit and Integration Test Execution Configuration.
