
import { DefectRecord } from "./defect-types";
import {
  createDefectSummary,
  DefectSummary,
} from "./defect-summary";

export interface ExecutiveDefectReport {
  reportTitle: string;
  reportVersion: string;
  generatedAt: string;
  reportingPeriod?: {
    start: string;
    end: string;
  };
  summary: DefectSummary;
  priorityDefects: DefectRecord[];
  unresolvedDefectCount: number;
  recommendations: string[];
  limitations: string[];
}

export interface DefectReportOptions {
  reportingPeriod?: {
    start: string;
    end: string;
  };
  includeResolved?: boolean;
}

function cloneDefect(record: DefectRecord): DefectRecord {
  return {
    ...record,
    evidence: record.evidence.map((item) => ({ ...item })),
    remediation: record.remediation
      ? { ...record.remediation }
      : undefined,
    verification: record.verification
      ? { ...record.verification }
      : undefined,
  };
}

export function createExecutiveDefectReport(
  records: DefectRecord[],
  options: DefectReportOptions = {},
): ExecutiveDefectReport {
  const reportTimestamp = new Date().toISOString();

  const summary = createDefectSummary(records);

  const unresolvedRecords = records.filter(
    (record) => record.status !== "resolved",
  );

  const priorityDefects = unresolvedRecords
    .filter(
      (record) =>
        record.severity === "critical" ||
        record.severity === "high",
    )
    .map(cloneDefect);

  const reportRecords = options.includeResolved
    ? records
    : unresolvedRecords;

  const recommendations: string[] = [];

  if (priorityDefects.length > 0) {
    recommendations.push(
      "Escalate unresolved critical and high-severity defects for human review.",
    );
  }

  if (unresolvedRecords.length > 0) {
    recommendations.push(
      "Assign accountable owners and document remediation plans for unresolved defects.",
    );
  }

  if (summary.resolvedCount > 0) {
    recommendations.push(
      "Retain verification evidence for all defects marked resolved.",
    );
  }

  if (records.length === 0) {
    recommendations.push(
      "No defect records were supplied. Confirm that the register was loaded before interpreting this report as evidence of a defect-free system.",
    );
  }

  if (recommendations.length === 0) {
    recommendations.push(
      "Continue routine monitoring and periodic independent validation.",
    );
  }

  return {
    reportTitle: "Executive Defect Oversight Report",
    reportVersion: "1.0.0",
    generatedAt: reportTimestamp,
    reportingPeriod: options.reportingPeriod,
    summary: {
      ...summary,
      byStatus: { ...summary.byStatus },
      bySeverity: { ...summary.bySeverity },
    },
    priorityDefects: priorityDefects.filter((record) =>
      options.includeResolved ? true : record.status !== "resolved",
    ),
    unresolvedDefectCount: unresolvedRecords.length,
    recommendations,
    limitations: [
      "This report reflects only the records supplied at generation time.",
      "The report does not independently verify the authenticity of evidence.",
      "A resolved status does not independently establish that a correction was effective.",
      "Human review and approval remain necessary for decisions requiring delegated or reserved authority.",
      "This report is an administrative aid and is not a certification of legal, regulatory, or security compliance.",
    ],
  };
}
