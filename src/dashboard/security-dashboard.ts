
export type SecurityHealth =
  | "HEALTHY"
  | "DEGRADED"
  | "CRITICAL"
  | "UNKNOWN";

export type SecuritySeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface AuthenticationMetrics {
  totalAttempts: number;
  successfulAttempts: number;
  failedAttempts: number;
  lockedAccounts: number;
  mfaVerified: number;
  mfaFailures: number;
  lastAttemptAt?: string;
}

export interface AccessControlMetrics {
  totalAccessChecks: number;
  permittedRequests: number;
  deniedRequests: number;
  privilegeEscalations: number;
  expiredCredentials: number;
  unauthorizedAdministrativeAttempts: number;
}

export interface SecurityIncidentSummary {
  id: string;
  category: string;
  severity: SecuritySeverity;
  status: "OPEN" | "INVESTIGATING" | "CONTAINED" | "RESOLVED";
  detectedAt: string;
  assignedTo?: string;
}

export interface AuditIntegritySummary {
  verified: boolean;
  recordsChecked: number;
  integrityFailures: number;
  lastVerifiedAt?: string;
  trustedCheckpointAvailable: boolean;
}

export interface SecurityFinding {
  id: string;
  category: string;
  severity: SecuritySeverity;
  description: string;
  detectedAt: string;
  remediationRequired: boolean;
}

export interface SecurityDashboardInput {
  authentication: AuthenticationMetrics;
  accessControl: AccessControlMetrics;
  incidents: SecurityIncidentSummary[];
  auditIntegrity: AuditIntegritySummary;
  findings: SecurityFinding[];
  monitoringAvailable: boolean;
  sourceDataVerified: boolean;
}

export interface SecurityDashboardResult {
  generatedAt: string;
  health: SecurityHealth;
  metrics: {
    authenticationFailureRate: number;
    accessDenialRate: number;
    openIncidents: number;
    criticalIncidents: number;
    unresolvedFindings: number;
    criticalFindings: number;
  };
  authentication: AuthenticationMetrics;
  accessControl: AccessControlMetrics;
  auditIntegrity: AuditIntegritySummary;
  incidents: SecurityIncidentSummary[];
  findings: SecurityFinding[];
  warnings: string[];
  recommendations: string[];
  sourceDataVerified: boolean;
}

const severityRank: Record<SecuritySeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4
};

function percentage(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(2));
}

function validateCount(value: number, field: string): void {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${field} must be a non-negative integer.`);
  }
}

function validateMetrics(input: SecurityDashboardInput): void {
  const values: Array<[number, string]> = [
    [input.authentication.totalAttempts, "totalAttempts"],
    [input.authentication.successfulAttempts, "successfulAttempts"],
    [input.authentication.failedAttempts, "failedAttempts"],
    [input.authentication.lockedAccounts, "lockedAccounts"],
    [input.authentication.mfaVerified, "mfaVerified"],
    [input.authentication.mfaFailures, "mfaFailures"],
    [input.accessControl.totalAccessChecks, "totalAccessChecks"],
    [input.accessControl.permittedRequests, "permittedRequests"],
    [input.accessControl.deniedRequests, "deniedRequests"],
    [input.accessControl.privilegeEscalations, "privilegeEscalations"],
    [input.accessControl.expiredCredentials, "expiredCredentials"],
    [
      input.accessControl.unauthorizedAdministrativeAttempts,
      "unauthorizedAdministrativeAttempts"
    ],
    [input.auditIntegrity.recordsChecked, "recordsChecked"],
    [input.auditIntegrity.integrityFailures, "integrityFailures"]
  ];

  for (const [value, field] of values) {
    validateCount(value, field);
  }

  if (
    input.authentication.successfulAttempts +
      input.authentication.failedAttempts >
    input.authentication.totalAttempts
  ) {
    throw new Error(
      "Authentication outcomes cannot exceed total attempts."
    );
  }

  if (
    input.accessControl.permittedRequests +
      input.accessControl.deniedRequests >
    input.accessControl.totalAccessChecks
  ) {
    throw new Error(
      "Access-control outcomes cannot exceed total access checks."
    );
  }

  if (input.auditIntegrity.integrityFailures > input.auditIntegrity.recordsChecked) {
    throw new Error(
      "Audit integrity failures cannot exceed records checked."
    );
  }
}

export class SecurityDashboard {
  generate(
    input: SecurityDashboardInput
  ): SecurityDashboardResult {
    validateMetrics(input);

    const warnings: string[] = [];
    const recommendations: string[] = [];

    const openIncidents = input.incidents.filter(
      incident => incident.status !== "RESOLVED"
    );

    const criticalIncidents = openIncidents.filter(
      incident => incident.severity === "CRITICAL"
    );

    const unresolvedFindings = input.findings.filter(
      finding => finding.remediationRequired
    );

    const criticalFindings = unresolvedFindings.filter(
      finding => finding.severity === "CRITICAL"
    );

    const authenticationFailureRate = percentage(
      input.authentication.failedAttempts,
      input.authentication.totalAttempts
    );

    const accessDenialRate = percentage(
      input.accessControl.deniedRequests,
      input.accessControl.totalAccessChecks
    );

    if (!input.monitoringAvailable) {
      warnings.push("Security monitoring availability could not be verified.");
      recommendations.push(
        "Restore monitoring and independently verify security telemetry."
      );
    }

    if (!input.sourceDataVerified) {
      warnings.push("Security dashboard source data is not independently verified.");
      recommendations.push(
        "Verify metric sources before relying on this dashboard for executive decisions."
      );
    }

    if (authenticationFailureRate >= 20) {
      warnings.push("Authentication failure rate is elevated.");
      recommendations.push(
        "Investigate failed login patterns, account lockouts, and possible credential attacks."
      );
    }

    if (input.accessControl.privilegeEscalations > 0) {
      warnings.push("Privilege escalation activity has been recorded.");
      recommendations.push(
        "Review privilege changes and confirm each action had verified authorization."
      );
    }

    if (input.accessControl.unauthorizedAdministrativeAttempts > 0) {
      warnings.push("Unauthorized administrative access attempts were recorded.");
      recommendations.push(
        "Review administrative access logs and verify account protections."
      );
    }

    if (criticalIncidents.length > 0) {
      warnings.push("One or more critical security incidents remain unresolved.");
      recommendations.push(
        "Escalate critical incidents to the authorized human security reviewer."
      );
    }

    if (criticalFindings.length > 0) {
      warnings.push("Critical security findings require remediation.");
      recommendations.push(
        "Assign corrective actions, deadlines, and independent verification."
      );
    }

    if (
      !input.auditIntegrity.verified ||
      input.auditIntegrity.integrityFailures > 0
    ) {
      warnings.push("Audit integrity verification failed.");
      recommendations.push(
        "Preserve available evidence and investigate audit-chain discrepancies."
      );
    }

    if (!input.auditIntegrity.trustedCheckpointAvailable) {
      warnings.push("No trusted external audit checkpoint is available.");
      recommendations.push(
        "Create independently protected, signed audit checkpoints."
      );
    }

    if (input.accessControl.expiredCredentials > 0) {
      warnings.push("Expired credentials remain represented in access-control metrics.");
      recommendations.push(
        "Review expired credentials and confirm they cannot access protected resources."
      );
    }

    const health = this.determineHealth({
      monitoringAvailable: input.monitoringAvailable,
      sourceDataVerified: input.sourceDataVerified,
      auditIntegrity: input.auditIntegrity,
      criticalIncidents: criticalIncidents.length,
      criticalFindings: criticalFindings.length,
      warnings
    });

    return {
      generatedAt: new Date().toISOString(),
      health,
      metrics: {
        authenticationFailureRate,
        accessDenialRate,
        openIncidents: openIncidents.length,
        criticalIncidents: criticalIncidents.length,
        unresolvedFindings: unresolvedFindings.length,
        criticalFindings: criticalFindings.length
      },
      authentication: { ...input.authentication },
      accessControl: { ...input.accessControl },
      auditIntegrity: { ...input.auditIntegrity },
      incidents: [...input.incidents].sort(
        (a, b) =>
          severityRank[b.severity] - severityRank[a.severity]
      ),
      findings: [...input.findings].sort(
        (a, b) =>
          severityRank[b.severity] - severityRank[a.severity]
      ),
      warnings,
      recommendations,
      sourceDataVerified: input.sourceDataVerified
    };
  }

  private determineHealth(input: {
    monitoringAvailable: boolean;
    sourceDataVerified: boolean;
    auditIntegrity: AuditIntegritySummary;
    criticalIncidents: number;
    criticalFindings: number;
    warnings: string[];
  }): SecurityHealth {
    if (
      input.criticalIncidents > 0 ||
      input.criticalFindings > 0 ||
      !input.auditIntegrity.verified ||
      input.auditIntegrity.integrityFailures > 0
    ) {
      return "CRITICAL";
    }

    if (!input.monitoringAvailable || !input.sourceDataVerified) {
      return "UNKNOWN";
    }

    if (
      input.warnings.length > 0 ||
      !input.auditIntegrity.trustedCheckpointAvailable
    ) {
      return "DEGRADED";
    }

    return "HEALTHY";
  }
}
