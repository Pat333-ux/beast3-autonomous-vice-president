
import { describe, expect, it } from "vitest";
import { createDefectSummary } from "../../src/validation/defect-summary";
import { DefectRecord } from "../../src/validation/defect-types";

function createDefect(
  overrides: Partial<DefectRecord> = {},
): DefectRecord {
  return {
    id: "DEF-001",
    title: "Missing approval verification",
    description: "Approval evidence requires review.",
    severity: "high",
    status: "open",
    createdAt: "2026-12-19T08:00:00.000Z",
    evidence: [],
    ...overrides,
  } as DefectRecord;
}

describe("createDefectSummary", () => {
  it("returns zero counts for an empty register", () => {
    const summary = createDefectSummary([]);

    expect(summary.total).toBe(0);
    expect(summary.openCount).toBe(0);
    expect(summary.resolvedCount).toBe(0);
    expect(summary.resolutionRate).toBe(0);
  });

  it("counts all supplied defect records", () => {
    const records = [
      createDefect({ id: "DEF-001" }),
      createDefect({ id: "DEF-002" }),
      createDefect({ id: "DEF-003" }),
    ];

    const summary = createDefectSummary(records);

    expect(summary.total).toBe(3);
  });

  it("counts defects by status", () => {
    const records = [
      createDefect({ id: "DEF-001", status: "open" }),
      createDefect({ id: "DEF-002", status: "in_progress" }),
      createDefect({ id: "DEF-003", status: "resolved" }),
      createDefect({ id: "DEF-004", status: "resolved" }),
    ];

    const summary = createDefectSummary(records);

    expect(summary.openCount).toBe(1);
    expect(summary.inProgressCount).toBe(1);
    expect(summary.resolvedCount).toBe(2);
  });

  it("counts defects by severity", () => {
    const records = [
      createDefect({ id: "DEF-001", severity: "critical" }),
      createDefect({ id: "DEF-002", severity: "high" }),
      createDefect({ id: "DEF-003", severity: "medium" }),
      createDefect({ id: "DEF-004", severity: "low" }),
      createDefect({ id: "DEF-005", severity: "critical" }),
    ];

    const summary = createDefectSummary(records);

    expect(summary.criticalCount).toBe(2);
    expect(summary.highCount).toBe(1);
    expect(summary.mediumCount).toBe(1);
    expect(summary.lowCount).toBe(1);
  });

  it("calculates the resolution rate correctly", () => {
    const records = [
      createDefect({ id: "DEF-001", status: "resolved" }),
      createDefect({ id: "DEF-002", status: "resolved" }),
      createDefect({ id: "DEF-003", status: "open" }),
      createDefect({ id: "DEF-004", status: "in_progress" }),
    ];

    const summary = createDefectSummary(records);

    expect(summary.resolutionRate).toBe(50);
  });

  it("rounds the resolution rate to two decimal places", () => {
    const records = [
      createDefect({ id: "DEF-001", status: "resolved" }),
      createDefect({ id: "DEF-002", status: "open" }),
      createDefect({ id: "DEF-003", status: "open" }),
    ];

    const summary = createDefectSummary(records);

    expect(summary.resolutionRate).toBe(33.33);
  });

  it("includes a generation timestamp", () => {
    const summary = createDefectSummary([]);

    expect(Number.isNaN(Date.parse(summary.generatedAt))).toBe(
      false,
    );
  });

  it("does not modify the supplied records", () => {
    const records = [
      createDefect({ id: "DEF-001", status: "resolved" }),
    ];

    const originalStatus = records[0].status;

    createDefectSummary(records);

    expect(records[0].status).toBe(originalStatus);
  });
});
