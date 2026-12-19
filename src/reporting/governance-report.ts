
import { createHash } from "node:crypto";

export type GovernanceRisk = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type GovernanceFindingStatus =
  | "OPEN"
  | "IN_REVIEW"
  | "RESOLVED"
  | "ACCEPTED";

export interface GovernanceFinding {
  id: string;
  category:
    | "AUTHORITY"
    | "APPROVAL"
    | "SUCCESSION"
    | "POLICY"
    | "AUDIT"
    | "SECURITY";
  risk: GovernanceRisk;
  status: GovernanceFindingStatus;
  description: string;
  evidenceReference?: string;
  createdAt: string;
}

export interface GovernanceMetrics {
  delegatedAuthorities: number;
  activeDelegations: number;
  expiredDelegations: number;
  approvalRequests: number;
  pendingApprovals: number;
  deniedApprovals: number;
  humanEscalations: number;
  policyViolations: number;
  auditEvents: number;
  verifiedAuditEvents: number;
  successionChecks: number;
  successfulSuccessionChecks: number;
}

export interface GovernanceReportInput {
  reportingPeriod: {
    start: string;
    end: string;
  };
  generatedBy: string;
  metrics: GovernanceMetrics;
  findings: GovernanceFinding[];
  policyVersion: string;
  sourceReferences: string[];
  auditIntegrityVerified: boolean;
}

export interface GovernanceReport {
  reportId: string;
  generatedAt: string;
  reportingPeriod: {
    start: string;
    end: string;
  };
  generatedBy: string;
  policyVersion: string;
  overallStatus: "NORMAL" | "ATTENTION_REQUIRED" | "CRITICAL";
  metrics: GovernanceMetrics;
  findingSummary: {
    total: number;
    open: number;
    highRisk: number;
    criticalRisk: number;
  };
  safeguards: {
    auditIntegrityVerified: boolean;
    humanApprovalRequiredForHighRisk: true;
    criticalActionsAutomaticallyBlocked: true;
    reportIsNotLegalCertification: true;
  };
  sourceReferences: string[];
  recommendations: string[];
  reportHash: string;
}

export class GovernanceReportGenerator {
  generate(input: GovernanceReportInput): GovernanceReport {
    this.validateInput(input);

    const findings = input.findings.map((finding) => ({
      ...finding,
    }));

    const metrics = { ...input.metrics };

    const openFindings = findings.filter(
      (finding) =>
        finding.status === "OPEN" ||
        finding.status === "IN_REVIEW"
    );

    const highRisk = openFindings.filter(
      (finding) => finding.risk === "HIGH"
    ).length;

    const criticalRisk = openFindings.filter(
      (finding) => finding.risk === "CRITICAL"
    ).length;

    const recommendations = this.buildRecommendations(
      metrics,
      openFindings,
      input.auditIntegrityVerified
    );

    const overallStatus =
      criticalRisk > 0 || !input.auditIntegrityVerified
        ? "CRITICAL"
        : highRisk > 0 ||
            metrics.pendingApprovals > 0 ||
            metrics.policyViolations > 0
          ? "ATTENTION_REQUIRED"
          : "NORMAL";

    const reportId = this.createReportId(input);
    const generatedAt = new Date().toISOString();

    const reportWithoutHash = {
      reportId,
      generatedAt,
      reportingPeriod: { ...input.reportingPeriod },
      generatedBy: input.generatedBy,
      policyVersion: input.policyVersion,
      overallStatus,
      metrics,
      findingSummary: {
        total: findings.length,
        open: openFindings.length,
        highRisk,
        criticalRisk,
      },
      safeguards: {
        auditIntegrityVerified: input.auditIntegrityVerified,
        humanApprovalRequiredForHighRisk: true as const,
        criticalActionsAutomaticallyBlocked: true as const,
        reportIsNotLegalCertification: true as const,
      },
      sourceReferences: [...input.sourceReferences],
      recommendations,
    };

    const reportHash = createHash("sha256")
      .update(JSON.stringify(reportWithoutHash))
      .digest("hex");

    return {
      ...reportWithoutHash,
      reportHash,
    };
  }

  private validateInput(input: GovernanceReportInput): void {
    if (!input || typeof input !== "object") {
      throw new Error("Governance report input is required.");
    }

    const start = Date.parse(input.reportingPeriod?.start);
    const end = Date.parse(input.reportingPeriod?.end);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error("Invalid governance reporting period.");
    }

    if (!input.generatedBy.trim()) {
      throw new Error("Report generator identity is required.");
    }

    if (!input.policyVersion.trim()) {
      throw new Error("Policy version is required.");
    }

    const metricValues = Object.values(input.metrics ?? {});

    if (
      metricValues.length !== 12 ||
      metricValues.some(
        (value) =>
          !Number.isSafeInteger(value) || value < 0
      )
    ) {
      throw new Error(
        "Governance metrics must contain twelve non-negative integers."
      );
    }

    if (!Array.isArray(input.findings)) {
      throw new Error("Findings must be an array.");
    }

    if (!Array.isArray(input.sourceReferences)) {
      throw new Error("Source references must be an array.");
    }

    for (const finding of input.findings) {
      if (
        !finding.id?.trim() ||
        !finding.description?.trim() ||
        !Number.isFinite(Date.parse(finding.createdAt))
      ) {
        throw new Error("Invalid governance finding.");
      }

      if (
        !["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(
          finding.risk
        )
      ) {
        throw new Error("Invalid governance finding risk.");
      }
    }

    if (
      new Set(input.findings.map((finding) => finding.id)).size !==
      input.findings.length
    ) {
      throw new Error("Duplicate governance finding identifiers.");
    }

    if (
      input.sourceReferences.some(
        (reference) =>
          typeof reference !== "string" ||
          reference.trim().length === 0
      )
    ) {
      throw new Error("Invalid governance source reference.");
    }
  }

  private buildRecommendations(
    metrics: GovernanceMetrics,
    findings: GovernanceFinding[],
    auditIntegrityVerified: boolean
  ): string[] {
    const recommendations: string[] = [];

    if (!auditIntegrityVerified) {
      recommendations.push(
        "Suspend reliance on the affected audit records and initiate an independent integrity investigation."
      );
    }

    if (
      findings.some((finding) => finding.risk === "CRITICAL")
    ) {
      recommendations.push(
        "Escalate critical governance findings to the authorized human governing officer immediately."
      );
    }

    if (metrics.pendingApprovals > 0) {
      recommendations.push(
        "Review pending approvals and confirm that each request has an authorized decision-maker."
      );
    }

    if (metrics.expiredDelegations > 0) {
      recommendations.push(
        "Review expired delegations and confirm that no expired authority remains usable."
      );
    }

    if (metrics.policyViolations > 0) {
      recommendations.push(
        "Investigate policy violations, preserve evidence, and assign corrective actions."
      );
    }

    if (
      metrics.successionChecks > 0 &&
      metrics.successfulSuccessionChecks <
        metrics.successionChecks
    ) {
      recommendations.push(
        "Review succession-readiness failures. Do not interpret an unavailable executive as automatic authorization."
      );
    }

    if (recommendations.length === 0) {
      recommendations.push(
        "Continue routine governance monitoring and retain supporting evidence for independent review."
      );
    }

    return recommendations;
  }

  private createReportId(input: GovernanceReportInput): string {
    const fingerprint = createHash("sha256")
      .update(
        [
          input.reportingPeriod.start,
          input.reportingPeriod.end,
          input.generatedBy,
          input.policyVersion,
          input.findings.map((finding) => finding.id).join("|"),
        ].join(":")
      )
      .digest("hex")
      .slice(0, 20);

    return `GOV-${fingerprint}`;
  }
}
