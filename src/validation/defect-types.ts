
export type DefectSeverity =
  | "critical"
  | "high"
  | "moderate"
  | "low";

export type DefectStatus =
  | "open"
  | "triaged"
  | "assigned"
  | "approved"
  | "in_progress"
  | "ready_for_test"
  | "verified"
  | "closed"
  | "reopened"
  | "accepted_with_risk"
  | "rejected";

export type DefectEvidenceType =
  | "test_output"
  | "build_output"
  | "compiler_output"
  | "integration_report"
  | "security_review"
  | "configuration_review"
  | "database_validation"
  | "change_record"
  | "other";

export interface DefectEvidence {
  evidenceId: string;
  type: DefectEvidenceType;
  description: string;
  reference: string;
  recordedAt: string;
  recordedBy: string;
}

export interface DefectRemediation {
  description: string;
  assignedOwner: string;
  proposedAt: string;
  targetDate?: string;
  approvalRequired: boolean;
  approvedBy?: string;
  approvedAt?: string;
}

export interface DefectVerification {
  method: string;
  result:
    | "not_run"
    | "passed"
    | "failed"
    | "blocked";
  executedAt?: string;
  executedBy?: string;
  evidenceIds: string[];
  reviewer?: string;
  reviewedAt?: string;
  notes?: string;
}

export interface DefectRecord {
  defectId: string;
  title: string;
  description: string;

  discoveredAt: string;
  repository: string;
  commitReference?: string;

  affectedComponent: string;
  affectedFile?: string;

  severity: DefectSeverity;
  status: DefectStatus;

  expectedBehavior: string;
  observedBehavior: string;

  evidence: DefectEvidence[];

  remediation?: DefectRemediation;
  verification: DefectVerification;

  reviewer?: string;
  closedAt?: string;

  createdAt: string;
  updatedAt: string;
}

export interface DefectRegisterSummary {
  total: number;
  bySeverity: Record<DefectSeverity, number>;
  byStatus: Record<DefectStatus, number>;
  openCritical: number;
  openHigh: number;
  verified: number;
  acceptedWithRisk: number;
  reopened: number;
}

export interface DefectValidationIssue {
  field: string;
  code: string;
  message: string;
}

export interface DefectValidationResult {
  valid: boolean;
  issues: DefectValidationIssue[];
}

export const DEFECT_SEVERITIES: readonly DefectSeverity[] = [
  "critical",
  "high",
  "moderate",
  "low"
];

export const DEFECT_STATUSES: readonly DefectStatus[] = [
  "open",
  "triaged",
  "assigned",
  "approved",
  "in_progress",
  "ready_for_test",
  "verified",
  "closed",
  "reopened",
  "accepted_with_risk",
  "rejected"
];

export const DEFECT_EVIDENCE_TYPES: readonly DefectEvidenceType[] = [
  "test_output",
  "build_output",
  "compiler_output",
  "integration_report",
  "security_review",
  "configuration_review",
  "database_validation",
  "change_record",
  "other"
];
