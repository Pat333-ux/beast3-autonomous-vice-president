
import {
  DEFECT_SEVERITIES,
  DEFECT_STATUSES,
  DEFECT_EVIDENCE_TYPES,
  type DefectRecord,
  type DefectValidationIssue,
  type DefectValidationResult
} from "./defect-types";

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidTimestamp(value: unknown): value is string {
  return (
    isNonEmptyString(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

function addIssue(
  issues: DefectValidationIssue[],
  field: string,
  code: string,
  message: string
): void {
  issues.push({ field, code, message });
}

export function validateDefectRecord(
  record: DefectRecord
): DefectValidationResult {
  const issues: DefectValidationIssue[] = [];

  if (!isNonEmptyString(record.defectId)) {
    addIssue(
      issues,
      "defectId",
      "DEFECT_ID_REQUIRED",
      "A unique defect identifier is required."
    );
  }

  if (!isNonEmptyString(record.title)) {
    addIssue(
      issues,
      "title",
      "TITLE_REQUIRED",
      "A defect title is required."
    );
  }

  if (!isNonEmptyString(record.description)) {
    addIssue(
      issues,
      "description",
      "DESCRIPTION_REQUIRED",
      "A defect description is required."
    );
  }

  if (!isValidTimestamp(record.discoveredAt)) {
    addIssue(
      issues,
      "discoveredAt",
      "DISCOVERY_TIMESTAMP_INVALID",
      "A valid discovery timestamp is required."
    );
  }

  if (!isNonEmptyString(record.repository)) {
    addIssue(
      issues,
      "repository",
      "REPOSITORY_REQUIRED",
      "The affected repository must be identified."
    );
  }

  if (!isNonEmptyString(record.affectedComponent)) {
    addIssue(
      issues,
      "affectedComponent",
      "COMPONENT_REQUIRED",
      "The affected component must be identified."
    );
  }

  if (!DEFECT_SEVERITIES.includes(record.severity)) {
    addIssue(
      issues,
      "severity",
      "SEVERITY_INVALID",
      "The supplied defect severity is not recognized."
    );
  }

  if (!DEFECT_STATUSES.includes(record.status)) {
    addIssue(
      issues,
      "status",
      "STATUS_INVALID",
      "The supplied defect status is not recognized."
    );
  }

  if (!isNonEmptyString(record.expectedBehavior)) {
    addIssue(
      issues,
      "expectedBehavior",
      "EXPECTED_BEHAVIOR_REQUIRED",
      "Expected behavior must be documented."
    );
  }

  if (!isNonEmptyString(record.observedBehavior)) {
    addIssue(
      issues,
      "observedBehavior",
      "OBSERVED_BEHAVIOR_REQUIRED",
      "Observed behavior must be documented."
    );
  }

  if (!Array.isArray(record.evidence)) {
    addIssue(
      issues,
      "evidence",
      "EVIDENCE_ARRAY_REQUIRED",
      "Evidence must be provided as an array."
    );
  } else {
    const evidenceIds = new Set<string>();

    record.evidence.forEach((item, index) => {
      if (!isNonEmptyString(item.evidenceId)) {
        addIssue(
          issues,
          `evidence.${index}.evidenceId`,
          "EVIDENCE_ID_REQUIRED",
          "Each evidence item requires an identifier."
        );
      } else if (evidenceIds.has(item.evidenceId)) {
        addIssue(
          issues,
          `evidence.${index}.evidenceId`,
          "EVIDENCE_ID_DUPLICATE",
          "Evidence identifiers must be unique within a defect."
        );
      } else {
        evidenceIds.add(item.evidenceId);
      }

      if (!DEFECT_EVIDENCE_TYPES.includes(item.type)) {
        addIssue(
          issues,
          `evidence.${index}.type`,
          "EVIDENCE_TYPE_INVALID",
          "Evidence type is not recognized."
        );
      }

      if (!isNonEmptyString(item.description)) {
        addIssue(
          issues,
          `evidence.${index}.description`,
          "EVIDENCE_DESCRIPTION_REQUIRED",
          "Evidence description is required."
        );
      }

      if (!isNonEmptyString(item.reference)) {
        addIssue(
          issues,
          `evidence.${index}.reference`,
          "EVIDENCE_REFERENCE_REQUIRED",
          "Evidence reference is required."
        );
      }

      if (!isValidTimestamp(item.recordedAt)) {
        addIssue(
          issues,
          `evidence.${index}.recordedAt`,
          "EVIDENCE_TIMESTAMP_INVALID",
          "Evidence recording timestamp is invalid."
        );
      }

      if (!isNonEmptyString(item.recordedBy)) {
        addIssue(
          issues,
          `evidence.${index}.recordedBy`,
          "EVIDENCE_ACTOR_REQUIRED",
          "The evidence recorder must be identified."
        );
      }
    });
  }

  if (!isValidTimestamp(record.createdAt)) {
    addIssue(
      issues,
      "createdAt",
      "CREATED_TIMESTAMP_INVALID",
      "A valid creation timestamp is required."
    );
  }

  if (!isValidTimestamp(record.updatedAt)) {
    addIssue(
      issues,
      "updatedAt",
      "UPDATED_TIMESTAMP_INVALID",
      "A valid update timestamp is required."
    );
  }

  if (
    record.status === "verified" ||
    record.status === "closed"
  ) {
    if (record.verification.result !== "passed") {
      addIssue(
        issues,
        "verification.result",
        "VERIFICATION_NOT_PASSED",
        "Verified or closed defects must have a passed verification result."
      );
    }

    if (!isNonEmptyString(record.verification.reviewer)) {
      addIssue(
        issues,
        "verification.reviewer",
        "VERIFICATION_REVIEWER_REQUIRED",
        "A reviewer must be identified before verification or closure."
      );
    }
  }

  if (record.status === "closed" && !isValidTimestamp(record.closedAt)) {
    addIssue(
      issues,
      "closedAt",
      "CLOSURE_TIMESTAMP_REQUIRED",
      "Closed defects require a valid closure timestamp."
    );
  }

  if (record.status === "accepted_with_risk") {
    if (!record.remediation) {
      addIssue(
        issues,
        "remediation",
        "RISK_ACCEPTANCE_RECORD_REQUIRED",
        "Risk acceptance requires a remediation or risk record."
      );
    } else if (!isNonEmptyString(record.remediation.approvedBy)) {
      addIssue(
        issues,
        "remediation.approvedBy",
        "RISK_APPROVER_REQUIRED",
        "An authorized human approver must be identified."
      );
    }
  }

  return {
    valid: issues.length === 0,
    issues
  };
}
