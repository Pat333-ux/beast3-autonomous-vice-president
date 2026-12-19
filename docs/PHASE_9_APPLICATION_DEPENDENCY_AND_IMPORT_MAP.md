# Phase 9 — Application Dependency and Import Map

**Repository:** `beast3-autonomous-vice-president`  
**Phase:** 9 — Integration Reconciliation and Automated Build Verification  
**Document:** Application Dependency and Import Map  
**Status:** Architecture Standard — Implementation Verification Pending

---

## 1. Purpose

This document establishes the intended dependency architecture for the BEAST 3.0 Autonomous Vice President application.

The objective is to ensure that executive operations, governance decisions, authorization controls, database persistence, identity verification, and audit services operate through clearly defined interfaces.

This map is a target architecture, not a declaration that every dependency has already been implemented or verified.

---

## 2. Dependency Architecture

The application should follow these layers:

1. Shared contracts and types
2. Domain models and governance policies
3. Application services and orchestration
4. Infrastructure adapters
5. Runtime interfaces and composition
6. Tests and automated verification

### Target dependency direction

```text
Shared Contracts
       |
       v
Domain Models and Policies
       |
       v
Application Services
       |
       v
Infrastructure Interfaces
       |
       v
Infrastructure Implementations
       |
       v
Runtime Composition
       |
       v
Application Execution
```

Tests may depend on the layers they verify. Production modules must not depend on test modules.

---

## 3. Architectural Rules

### Rule 1 — Shared contracts remain independent

Shared contracts must not import executive implementations, database adapters, runtime services, or user-interface modules.

### Rule 2 — Domain logic remains infrastructure-independent

Governance rules, approval policies, succession rules, and deterministic policy decisions must not directly depend on PostgreSQL, HTTP frameworks, Docker, or external identity providers.

### Rule 3 — Application services use interfaces

Application services should receive repositories, identity verifiers, authority providers, and audit services through defined interfaces.

### Rule 4 — Infrastructure implements interfaces

Database repositories and external service adapters must implement the contracts defined by the application architecture.

### Rule 5 — Runtime composition owns wiring

A single runtime composition layer should construct and connect the application services and infrastructure adapters.

### Rule 6 — No circular dependencies

Modules must not create circular import chains. Shared contracts must not import their consumers.

### Rule 7 — Authorization is never bypassed

Executive actions requiring authorization must pass through the approved identity, authority, delegation, and approval verification process.

### Rule 8 — Audit evidence must be preserved

Decision execution and authorization events must produce the required audit evidence. A recommendation must never be treated as an approval.

---

## 4. Root Module Dependency Map

The following root-level modules appeared in the supplied repository listing. Their intended layers are architectural classifications based on their filenames. Actual imports and implementations remain to be verified.

| Module | Intended layer | Expected dependencies | Forbidden dependencies |
|---|---|---|---|
| `vice-president.ts` | Runtime/application entry | Application services, contracts | Direct database internals |
| `executive-dashboard.ts` | Presentation | Read-only application interfaces | Direct authorization bypass |
| `executive-status.ts` | Application/query | Contracts, status services | Database implementation details |
| `operations-manager.ts` | Application | Task and operations interfaces | Direct privileged execution |
| `task-orchestrator.ts` | Application | Task contracts, policy interfaces | Direct identity-provider internals |
| `command-router.ts` | Application/interface | Contracts, authorization services | Unverified command execution |
| `availability-monitor.ts` | Infrastructure/application | Health-check interfaces | Governance policy mutation |
| `continuity-controller.ts` | Application/domain | Succession and continuity policies | Self-appointed authority |
| `approval-rules.ts` | Domain/policy | Shared policy contracts | Database and HTTP frameworks |
| `authority-registry.ts` | Domain/application | Authority contracts | Caller-supplied authority claims |
| `executive-delegation.ts` | Domain/application | Delegation contracts, policy interfaces | Unverified delegation creation |
| `executive-identity.ts` | Domain/application | Identity contracts | Trusting unverified identity data |
| `governance-validator.ts` | Domain/policy | Governance contracts | Infrastructure-specific logic |
| `conflict-resolution.ts` | Domain/application | Conflict policy contracts | Unreviewed privileged actions |
| `deterministic-policy-engine.ts` | Domain/policy | Versioned policy contracts | Direct database writes |
| `policy-versioning.ts` | Domain/application | Policy contracts | Runtime-specific dependencies |
| `succession-rules.ts` | Domain/policy | Succession contracts | Self-authorized succession |

**Verification status:** All actual imports, exported symbols, and runtime relationships must be inspected before this map can be marked verified.

---

## 5. Source Directory Dependency Map

The repository contains `src/`, `database/`, `tests/`, `scripts/`, `config/`, and `.github/`.

The detailed contents of these directories must be inventoried before exact import relationships can be confirmed.

The following modules represent intended architectural responsibilities, not confirmed directory contents.

| Intended module | Intended responsibility | Dependency direction |
|---|---|---|
| Shared integration contracts | Common application interfaces | Independent |
| Decision authorization | Authorization lifecycle | Contracts and policy |
| Authority verification | Identity and delegated authority checks | Contracts and provider interfaces |
| Decision ledger | Decision persistence | Repository interfaces |
| Audit integrity | Audit evidence and verification | Contracts and cryptographic interfaces |
| Decision workflow | Executive decision orchestration | Domain policies and application interfaces |
| Integration coordinator | Cross-service transaction coordination | Application interfaces |
| Database adapters | Persistent storage | Repository interfaces |
| Runtime adapters | HTTP, command, and process integration | Application interfaces |

**Status:** To verify against the actual source tree.

---

## 6. Expected Infrastructure Boundaries

The following infrastructure services should be accessed through interfaces:

### Database

Expected responsibilities:

- Persist decision records.
- Persist authorization records.
- Store audit events.
- Enforce transaction boundaries.
- Support concurrency controls.
- Provide migration tracking.

### Identity

Expected responsibilities:

- Verify authenticated principals.
- Validate identity status.
- Enforce authentication freshness.
- Reject invalid or revoked credentials.

### Authority

Expected responsibilities:

- Verify assigned roles.
- Validate delegated authority.
- Enforce action scope.
- Enforce financial and operational limits.
- Check delegation expiration and revocation.

### Audit

Expected responsibilities:

- Record authorization decisions.
- Record executive actions.
- Preserve decision history.
- Verify event integrity.
- Support independent audit review.

No application module should bypass these interfaces by directly trusting request-supplied identity, role, or approval values.

---

## 7. Import Restrictions

The following patterns must be prevented:

### Circular imports

```text
Module A -> Module B -> Module A
```

### Domain-to-database coupling

```text
Governance Policy -> PostgreSQL Client
```

### Authorization bypass

```text
Command Router -> Privileged Execution
```

without a verified authorization decision.

### Runtime-to-test coupling

```text
Production Application -> Test Fixtures
```

### Shared-contract contamination

```text
Shared Contracts -> Executive Implementation
```

All these patterns must be corrected or explicitly justified before production acceptance.

---

## 8. Import Inspection Procedure

Run the following commands from the repository root.

### Step 1 — Inspect the package configuration

```bash
cat package.json
```

Identify:

- TypeScript version
- Runtime version requirements
- Build scripts
- Test scripts
- Lint scripts
- Dependency packages

### Step 2 — Inspect TypeScript configuration

```bash
cat tsconfig.json
```

Check:

- Module resolution
- Strict type checking
- Path aliases
- Included source directories
- Excluded test and build directories

### Step 3 — List source files

```bash
find src -type f
```

### Step 4 — Inspect imports

```bash
grep -R "^[[:space:]]*import " src --include="*.ts"
```

Also inspect root-level TypeScript files:

```bash
grep -n "^[[:space:]]*import " ./*.ts
```

### Step 5 — Inspect installed dependencies

```bash
npm ls --depth=0
```

### Step 6 — Check TypeScript compilation

If TypeScript is configured and installed:

```bash
npx tsc --noEmit
```

### Step 7 — Optional circular dependency inspection

If a compatible dependency-analysis tool is installed:

```bash
npx madge --circular src
```

These commands are inspection instructions. They have not been executed as part of this document.

---

## 9. Dependency Verification Worksheet

Complete this worksheet during implementation reconciliation.

| Verification item | Required evidence | Status |
|---|---|---|
| Shared contracts are independent | Import inspection | To verify |
| Domain modules avoid database imports | Import inspection | To verify |
| Application services use interfaces | Source review | To verify |
| Database adapters implement interfaces | TypeScript compilation | To verify |
| Identity verification is enforced | Authorization tests | To verify |
| Delegated authority is enforced | Authority tests | To verify |
| Audit services are connected | Integration tests | To verify |
| Runtime composition is centralized | Entry-point inspection | To verify |
| No circular dependencies exist | Dependency analysis | To verify |
| Tests are isolated from production modules | Import inspection | To verify |

---

## 10. Acceptance Criteria

This document may be marked verified only after:

1. The actual source tree has been inventoried.
2. Existing import statements have been inspected.
3. The shared contract definitions have been reconciled.
4. Domain and application boundaries have been confirmed.
5. Infrastructure adapters have been matched to their interfaces.
6. Circular dependencies have been checked.
7. TypeScript compilation has succeeded.
8. All discovered violations have remediation records.
9. Authorization and audit boundaries have passed their applicable tests.

---

## 11. Security and Governance Requirement

The Autonomous Vice President must remain a bounded executive administration system.

Technical dependency design must never grant the application authority that has not been formally delegated.

The application may analyze, recommend, coordinate, monitor, and execute authorized administrative operations.

Reserved legal, constitutional, ownership, financial, and governing decisions remain subject to the applicable human approval and governance controls.

---

## 12. Phase 9 Completion Record

**Document:** Application Dependency and Import Map  
**Phase:** 9  
**File:** 4 of 12  
**Implementation status:** Architecture documented; source verification pending  
**Compilation status:** Not yet verified  
**Test status:** Not yet verified  
**Approval status:** Pending integration review

**Next document:** Phase 9 Database Schema and Migration Reconciliation.
