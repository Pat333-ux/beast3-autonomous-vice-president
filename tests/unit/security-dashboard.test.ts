
import { describe, expect, it } from "vitest";
import {
  SecurityDashboard,
  type SecurityDashboardInput
} from "../../src/dashboard/security-dashboard";

function createInput(): SecurityDashboardInput {
  return {
    authentication: {
      totalAttempts: 100,
      successfulAttempts: 90,
      failedAttempts: 10,
      lockedAccounts: 0,
      mfaVerified: 90,
      mfaFailures: 0
    },
    accessControl: {
      totalAccessChecks: 100,
      permittedRequests: 95,
      deniedRequests: 5,
      privilegeEscalations: 0,
      expiredCredentials: 0,
      unauthorizedAdministrativeAttempts: 0
    },
    incidents: [],
    auditIntegrity: {
      verified: true,
      recordsChecked: 100,
      integrityFailures: 0,
      trustedCheckpointAvailable: true
    },
    findings: [],
    monitoringAvailable: true,
    sourceDataVerified: true
  };
}

describe("SecurityDashboard", () => {
  const dashboard = new SecurityDashboard();

  it("generates a healthy dashboard when all controls pass", () => {
    const result = dashboard.generate(createInput());

    expect(result.health).toBe("HEALTHY");
    expect(result.metrics.authenticationFailureRate).toBe(10);
    expect(result.metrics.accessDenialRate).toBe(5);
    expect(result.warnings).toHaveLength(0);
  });

  it("calculates authentication failure rate", () => {
    const input = createInput();

    input.authentication.totalAttempts = 20;
    input.authentication.successfulAttempts = 10;
    input.authentication.failedAttempts = 10;

    const result = dashboard.generate(input);

    expect(result.metrics.authenticationFailureRate).toBe(50);
    expect(result.health).toBe("DEGRADED");
  });

  it("reports elevated authentication failures", () => {
    const input = createInput();

    input.authentication.failedAttempts = 25;
    input.authentication.successfulAttempts = 75;

    const result = dashboard.generate(input);

    expect(result.warnings).toContain(
      "Authentication failure rate is elevated."
    );
  });

  it("reports privilege escalation activity", () => {
    const input = createInput();
    input.accessControl.privilegeEscalations = 1;

    const result = dashboard.generate(input);

    expect(result.warnings).toContain(
      "Privilege escalation activity has been recorded."
    );
  });

  it("reports unauthorized administrative attempts", () => {
    const input = createInput();
    input.accessControl.unauthorizedAdministrativeAttempts = 2;

    const result = dashboard.generate(input);

    expect(result.warnings).toContain(
      "Unauthorized administrative access attempts were recorded."
    );
  });

  it("classifies unresolved critical incidents as critical", () => {
    const input = createInput();

    input.incidents.push({
      id: "incident-001",
      category: "ACCESS_CONTROL",
      severity: "CRITICAL",
      status: "OPEN",
      detectedAt: "2026-12-18T12:00:00.000Z"
    });

    const result = dashboard.generate(input);

    expect(result.health).toBe("CRITICAL");
    expect(result.metrics.criticalIncidents).toBe(1);
    expect(result.metrics.openIncidents).toBe(1);
  });

  it("does not count resolved incidents as open", () => {
    const input = createInput();

    input.incidents.push({
      id: "incident-002",
      category: "AUTHENTICATION",
      severity: "CRITICAL",
      status: "RESOLVED",
      detectedAt: "2026-12-18T12:00:00.000Z"
    });

    const result = dashboard.generate(input);

    expect(result.metrics.openIncidents).toBe(0);
    expect(result.metrics.criticalIncidents).toBe(0);
    expect(result.health).toBe("HEALTHY");
  });

  it("classifies unresolved critical findings as critical", () => {
    const input = createInput();

    input.findings.push({
      id: "finding-001",
      category: "CREDENTIAL_SECURITY",
      severity: "CRITICAL",
      description: "A critical credential exposure requires investigation.",
      detectedAt: "2026-12-18T12:00:00.000Z",
      remediationRequired: true
    });

    const result = dashboard.generate(input);

    expect(result.health).toBe("CRITICAL");
    expect(result.metrics.criticalFindings).toBe(1);
  });

  it("does not count findings that require no remediation", () => {
    const input = createInput();

    input.findings.push({
      id: "finding-002",
      category: "CONFIGURATION",
      severity: "HIGH",
      description: "Informational finding.",
      detectedAt: "2026-12-18T12:00:00.000Z",
      remediationRequired: false
    });

    const result = dashboard.generate(input);

    expect(result.metrics.unresolvedFindings).toBe(0);
    expect(result.health).toBe("HEALTHY");
  });

  it("classifies audit integrity failures as critical", () => {
    const input = createInput();

    input.auditIntegrity.verified = false;
    input.auditIntegrity.integrityFailures = 1;

    const result = dashboard.generate(input);

    expect(result.health).toBe("CRITICAL");
    expect(result.warnings).toContain(
      "Audit integrity verification failed."
    );
  });

  it("reports missing trusted audit checkpoints", () => {
    const input = createInput();
    input.auditIntegrity.trustedCheckpointAvailable = false;

    const result = dashboard.generate(input);

    expect(result.health).toBe("DEGRADED");
    expect(result.warnings).toContain(
      "No trusted external audit checkpoint is available."
    );
  });

  it("returns unknown when monitoring is unavailable", () => {
    const input = createInput();
    input.monitoringAvailable = false;

    const result = dashboard.generate(input);

    expect(result.health).toBe("UNKNOWN");
  });

  it("returns unknown when source data is unverified", () => {
    const input = createInput();
    input.sourceDataVerified = false;

    const result = dashboard.generate(input);

    expect(result.health).toBe("UNKNOWN");
  });

  it("rejects negative authentication metrics", () => {
    const input = createInput();
    input.authentication.failedAttempts = -1;

    expect(() => dashboard.generate(input)).toThrow(
      "failedAttempts must be a non-negative integer."
    );
  });

  it("rejects authentication outcomes exceeding total attempts", () => {
    const input = createInput();
    input.authentication.failedAttempts = 20;

    expect(() => dashboard.generate(input)).toThrow(
      "Authentication outcomes cannot exceed total attempts."
    );
  });

  it("rejects access-control outcomes exceeding total checks", () => {
    const input = createInput();
    input.accessControl.deniedRequests = 20;

    expect(() => dashboard.generate(input)).toThrow(
      "Access-control outcomes cannot exceed total access checks."
    );
  });

  it("rejects audit failures exceeding checked records", () => {
    const input = createInput();
    input.auditIntegrity.integrityFailures = 101;

    expect(() => dashboard.generate(input)).toThrow(
      "Audit integrity failures cannot exceed records checked."
    );
  });

  it("returns zero rates when there are no recorded events", () => {
    const input = createInput();

    input.authentication.totalAttempts = 0;
    input.authentication.successfulAttempts = 0;
    input.authentication.failedAttempts = 0;

    input.accessControl.totalAccessChecks = 0;
    input.accessControl.permittedRequests = 0;
    input.accessControl.deniedRequests = 0;

    const result = dashboard.generate(input);

    expect(result.metrics.authenticationFailureRate).toBe(0);
    expect(result.metrics.accessDenialRate).toBe(0);
  });

  it("sorts incidents by severity without changing the input array", () => {
    const input = createInput();

    input.incidents = [
      {
        id: "low-001",
        category: "CONFIGURATION",
        severity: "LOW",
        status: "OPEN",
        detectedAt: "2026-12-18T12:00:00.000Z"
      },
      {
        id: "critical-001",
        category: "ACCESS_CONTROL",
        severity: "CRITICAL",
        status: "OPEN",
        detectedAt: "2026-12-18T12:01:00.000Z"
      }
    ];

    const originalFirstId = input.incidents[0].id;
    const result = dashboard.generate(input);

    expect(result.incidents[0].severity).toBe("CRITICAL");
    expect(input.incidents[0].id).toBe(originalFirstId);
  });

  it("returns a generation timestamp", () => {
    const result = dashboard.generate(createInput());

    expect(Number.isNaN(Date.parse(result.generatedAt))).toBe(false);
  });
});
