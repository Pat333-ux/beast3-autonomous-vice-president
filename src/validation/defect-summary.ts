
import { DefectRecord } from "./defect-types";

export interface DefectSummary {
  total: number;
  byStatus: Record<string, number>;
  bySeverity: Record<string, number>;
  openCount: number;
  inProgressCount: number;
  resolvedCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  resolutionRate: number;
  generatedAt: string;
}

export function createDefectSummary(
  records: DefectRecord[],
): DefectSummary {
  const byStatus: Record<string, number> = {};
  const bySeverity: Record<string, number> = {};

  for (const record of records) {
    byStatus[record.status] =
      (byStatus[record.status] ?? 0) + 1;

    bySeverity[record.severity] =
      (bySeverity[record.severity] ?? 0) + 1;
  }

  const total = records.length;

  const resolvedCount = records.filter(
    (record) => record.status === "resolved",
  ).length;

  const resolutionRate =
    total === 0
      ? 0
      : Number(((resolvedCount / total) * 100).toFixed(2));

  return {
    total,
    byStatus,
    bySeverity,
    openCount: byStatus["open"] ?? 0,
    inProgressCount: byStatus["in_progress"] ?? 0,
    resolvedCount,
    criticalCount: bySeverity["critical"] ?? 0,
    highCount: bySeverity["high"] ?? 0,
    mediumCount: bySeverity["medium"] ?? 0,
    lowCount: bySeverity["low"] ?? 0,
    resolutionRate,
    generatedAt: new Date().toISOString(),
  };
}
