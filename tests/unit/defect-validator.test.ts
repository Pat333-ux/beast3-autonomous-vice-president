
import { describe, expect, it } from "vitest";

import {
  validateDefectRecord
} from "../../src/validation/defect-validator";

import type {
  DefectRecord
} from "../../src/validation/defect-types";

function createValidDefect(): DefectRecord {
  return {
    defectId: "BEAST-DEF-2026-0001",
    title: "Missing build configuration",
    description: "The repository is missing a required build configuration.",
    discoveredAt: "2026-12-19T10:00:00.000Z",
    repository: "beast3-autonomous-vice-president",
    commitReference: "abc123",
    affectedComponent: "Build validation",
    affectedFile: "package.json",
    severity: "moderate",
    status: "open",
    expectedBehavior: "The repository should contain a valid build script.",
    observedBehavior: "The build script was not found.",
    evidence: [
      {
        evidenceId: "EVIDENCE-001",
        type: "configuration_review",
        description: "Package configuration inspection.",
        reference: "reports/build-validation.json",
        recordedAt: "2026-12-19T10:05:00.000Z",
        recordedBy: "test-runner"
      }
    ],
    verification: {
      method: "Run build configuration validation.",
      result: "not_run",
      evidenceIds: []
    },
    createdAt: "2026-12-19T10:00:00.000Z",
    updatedAt: "2026-12-19T10:05:00.000Z"
  };
}

describe("validateDefectRecord", () => {
  it("accepts a complete open defect record", () => {
    const result = validateDefectRecord(createValidDefect());

    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("rejects a missing defect identifier", () => {
    const record = createValidDefect();
    record.defectId = "";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        field: "defectId",
        code: "DEFECT_ID_REQUIRED"
      })
    );
  });

  it("rejects an empty defect title", () => {
    const record = createValidDefect();
    record.title = " ";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "TITLE_REQUIRED"
      })
    );
  });

  it("rejects an invalid severity", () => {
    const record = createValidDefect();

    record.severity = "urgent" as DefectRecord["severity"];

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "SEVERITY_INVALID"
      })
    );
  });

  it("rejects an invalid lifecycle status", () => {
    const record = createValidDefect();

    record.status = "finished" as DefectRecord["status"];

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "STATUS_INVALID"
      })
    );
  });

  it("rejects an invalid discovery timestamp", () => {
    const record = createValidDefect();
    record.discoveredAt = "not-a-date";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "DISCOVERY_TIMESTAMP_INVALID"
      })
    );
  });

  it("rejects evidence without a reference", () => {
    const record = createValidDefect();
    record.evidence[0].reference = "";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "EVIDENCE_REFERENCE_REQUIRED"
      })
    );
  });

  it("rejects duplicate evidence identifiers", () => {
    const record = createValidDefect();

    record.evidence.push({
      ...record.evidence[0]
    });

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "EVIDENCE_ID_DUPLICATE"
      })
    );
  });

  it("does not allow a defect to be verified without a passed result", () => {
    const record = createValidDefect();

    record.status = "verified";
    record.verification.result = "not_run";
    record.verification.reviewer = "reviewer-001";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "VERIFICATION_NOT_PASSED"
      })
    );
  });

  it("requires a reviewer before verification", () => {
    const record = createValidDefect();

    record.status = "verified";
    record.verification.result = "passed";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "VERIFICATION_REVIEWER_REQUIRED"
      })
    );
  });

  it("requires a closure timestamp for closed defects", () => {
    const record = createValidDefect();

    record.status = "closed";
    record.verification.result = "passed";
    record.verification.reviewer = "reviewer-001";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "CLOSURE_TIMESTAMP_REQUIRED"
      })
    );
  });

  it("requires an identified approver for accepted risk", () => {
    const record = createValidDefect();

    record.status = "accepted_with_risk";
    record.remediation = {
      description: "Temporary risk acceptance pending correction.",
      assignedOwner: "engineering-team",
      proposedAt: "2026-12-19T10:10:00.000Z",
      approvalRequired: true
    };

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: "RISK_APPROVER_REQUIRED"
      })
    );
  });

  it("accepts a closed defect with passed verification and reviewer", () => {
    const record = createValidDefect();

    record.status = "closed";
    record.verification.result = "passed";
    record.verification.reviewer = "reviewer-001";
    record.closedAt = "2026-12-19T12:00:00.000Z";

    const result = validateDefectRecord(record);

    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });
});
