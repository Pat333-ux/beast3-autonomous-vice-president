
import {
  AUTHORIZATION_STATUSES,
  DECISION_CATEGORIES,
  DECISION_EVIDENCE_TYPES,
  DECISION_PRIORITIES,
  DECISION_STATUSES,
  type DecisionValidationIssue,
  type DecisionValidationResult,
} from "./decision-types";

const PRIORITY_VALUES = new Set<string>(DECISION_PRIORITIES);
const CATEGORY_VALUES = new Set<string>(DECISION_CATEGORIES);
const STATUS_VALUES = new Set<string>(DECISION_STATUSES);
const AUTHORIZATION_VALUES = new Set<string>(AUTHORIZATION_STATUSES);
const EVIDENCE_TYPE_VALUES = new Set<string>(DECISION_EVIDENCE_TYPES);

const RISK_LEVELS = new Set(["low", "medium", "high"]);

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    !Number.isNaN(Date.parse(value))
  );
}

function addIssue(
  issues: DecisionValidationIssue[],
  field: string,
  code: string,
  message: string,
): void {
  issues.push({ field, code, message });
}

function validateEvidence(
  evidence: unknown,
  issues: DecisionValidationIssue[],
): Set<string> {
  const evidenceIds = new Set<string>();

  if (!Array.isArray(evidence)) {
    addIssue(
      issues,
      "evidence",
      "INVALID_EVIDENCE_LIST",
      "Evidence must be an array.",
    );
    return evidenceIds;
  }

  evidence.forEach((item, index) => {
    const field = `evidence[${index}]`;

    if (!isRecord(item)) {
      addIssue(
        issues,
        field,
        "INVALID_EVIDENCE_ITEM",
        "Each evidence item must be an object.",
      );
      return;
    }

    if (!isNonEmptyString(item.id)) {
      addIssue(
        issues,
        `${field}.id`,
        "REQUIRED_EVIDENCE_ID",
        "Evidence must have a non-empty ID.",
      );
    } else if (evidenceIds.has(item.id)) {
      addIssue(
        issues,
        `${field}.id`,
        "DUPLICATE_EVIDENCE_ID",
        "Evidence IDs must be unique within a decision.",
      );
    } else {
      evidenceIds.add(item.id);
    }

    if (
      typeof item.type !== "string" ||
      !EVIDENCE_TYPE_VALUES.has(item.type)
    ) {
      addIssue(
        issues,
        `${field}.type`,
        "INVALID_EVIDENCE_TYPE",
        "Evidence type is not supported.",
      );
    }

    for (const property of ["reference", "description", "source"] as const) {
      if (!isNonEmptyString(item[property])) {
        addIssue(
          issues,
          `${field}.${property}`,
          "REQUIRED_EVIDENCE_FIELD",
          `${property} must be a non-empty string.`,
        );
      }
    }

    if (!isValidDate(item.collectedAt)) {
      addIssue(
        issues,
        `${field}.collectedAt`,
        "INVALID_COLLECTION_DATE",
        "Evidence must include a valid collection date.",
      );
    }

    if (typeof item.verified !== "boolean") {
      addIssue(
        issues,
        `${field}.verified`,
        "INVALID_VERIFICATION_FLAG",
        "Evidence verification must be true or false.",
      );
    }
  });

  return evidenceIds;
}

function validateRisks(
  risks: unknown,
  issues: DecisionValidationIssue[],
): void {
  if (!Array.isArray(risks)) {
    addIssue(
      issues,
      "risks",
      "INVALID_RISK_LIST",
      "Risks must be an array.",
    );
    return;
  }

  risks.forEach((risk, index) => {
    const field = `risks[${index}]`;

    if (!isRecord(risk)) {
      addIssue(
        issues,
        field,
        "INVALID_RISK_ITEM",
        "Each risk must be an object.",
      );
      return;
    }

    for (const property of ["category", "description", "severity"] as const) {
      if (!isNonEmptyString(risk[property])) {
        addIssue(
          issues,
          `${field}.${property}`,
          "REQUIRED_RISK_FIELD",
          `${property} must be a non-empty string.`,
        );
      }
    }

    if (
      typeof risk.likelihood !== "string" ||
      !RISK_LEVELS.has(risk.likelihood)
    ) {
      addIssue(
        issues,
        `${field}.likelihood`,
        "INVALID_RISK_LIKELIHOOD",
        "Risk likelihood must be low, medium, or high.",
      );
    }

    if (
      risk.mitigation !== undefined &&
      typeof risk.mitigation !== "string"
    ) {
      addIssue(
        issues,
        `${field}.mitigation`,
        "INVALID_RISK_MITIGATION",
        "Risk mitigation must be a string when provided.",
      );
    }
  });
}

function validateRecommendation(
  recommendation: unknown,
  evidenceIds: Set<string>,
  issues: DecisionValidationIssue[],
): void {
  if (recommendation === undefined) {
    return;
  }

  if (!isRecord(recommendation)) {
    addIssue(
      issues,
      "recommendation",
      "INVALID_RECOMMENDATION",
      "Recommendation must be an object when provided.",
    );
    return;
  }

  for (const property of ["summary", "rationale"] as const) {
    if (!isNonEmptyString(recommendation[property])) {
      addIssue(
        issues,
        `recommendation.${property}`,
        "REQUIRED_RECOMMENDATION_FIELD",
        `${property} must be a non-empty string.`,
      );
    }
  }

  if (!Array.isArray(recommendation.supportingEvidenceIds)) {
    addIssue(
      issues,
      "recommendation.supportingEvidenceIds",
      "INVALID_SUPPORTING_EVIDENCE",
      "Supporting evidence IDs must be an array.",
    );
  } else {
    recommendation.supportingEvidenceIds.forEach((id, index) => {
      if (!isNonEmptyString(id)) {
        addIssue(
          issues,
          `recommendation.supportingEvidenceIds[${index}]`,
          "INVALID_EVIDENCE_REFERENCE",
          "Each supporting evidence ID must be a non-empty string.",
        );
      } else if (!evidenceIds.has(id)) {
        addIssue(
          issues,
          `recommendation.supportingEvidenceIds[${index}]`,
          "UNKNOWN_EVIDENCE_REFERENCE",
          "Recommendation references evidence that is not attached to this decision.",
        );
      }
    });
  }

  if (!Array.isArray(recommendation.identifiedRisks)) {
    addIssue(
      issues,
      "recommendation.identifiedRisks",
      "INVALID_RECOMMENDATION_RISKS",
      "Identified recommendation risks must be an array.",
    );
  }

  if (
    !Array.isArray(recommendation.limitations) ||
    recommendation.limitations.some(
      (limitation) => !isNonEmptyString(limitation),
    )
  ) {
    addIssue(
      issues,
      "recommendation.limitations",
      "INVALID_RECOMMENDATION_LIMITATIONS",
      "Recommendation limitations must be an array of non-empty strings.",
    );
  }

  if (!isValidDate(recommendation.generatedAt)) {
    addIssue(
      issues,
      "recommendation.generatedAt",
      "INVALID_RECOMMENDATION_DATE",
      "Recommendation must include a valid generation date.",
    );
  }

  if (typeof recommendation.requiresHumanReview !== "boolean") {
    addIssue(
      issues,
      "recommendation.requiresHumanReview",
      "INVALID_HUMAN_REVIEW_FLAG",
      "Human review requirement must be true or false.",
    );
  }
}

function validateAuthorization(
  authorization: unknown,
  issues: DecisionValidationIssue[],
): void {
  if (!isRecord(authorization)) {
    addIssue(
      issues,
      "authorization",
      "INVALID_AUTHORIZATION",
      "Authorization must be an object.",
    );
    return;
  }

  if (
    typeof authorization.status !== "string" ||
    !AUTHORIZATION_VALUES.has(authorization.status)
  ) {
    addIssue(
      issues,
      "authorization.status",
      "INVALID_AUTHORIZATION_STATUS",
      "Authorization status is not supported.",
    );
  }

  const optionalStringFields = [
    "assignedReviewerId",
    "reviewerIdentity",
    "authorizationReference",
    "approvedAt",
    "expiresAt",
    "revocationReference",
  ] as const;

  for (const property of optionalStringFields) {
    const value = authorization[property];

    if (value !== undefined && typeof value !== "string") {
      addIssue(
        issues,
        `authorization.${property}`,
        "INVALID_AUTHORIZATION_FIELD",
        `${property} must be a string when provided.`,
      );
    }
  }

  for (const property of ["approvedAt", "expiresAt"] as const) {
    const value = authorization[property];

    if (value !== undefined && !isValidDate(value)) {
      addIssue(
        issues,
        `authorization.${property}`,
        "INVALID_AUTHORIZATION_DATE",
        `${property} must be a valid date when provided.`,
      );
    }
  }

  if (
    authorization.status === "approved" &&
    (
      !isNonEmptyString(authorization.reviewerIdentity) ||
      !isNonEmptyString(authorization.authorizationReference) ||
      !isValidDate(authorization.approvedAt)
    )
  ) {
    addIssue(
      issues,
      "authorization",
      "INCOMPLETE_APPROVAL_RECORD",
      "An approved authorization requires reviewer identity, an authorization reference, and an approval date.",
    );
  }

  if (
    authorization.status === "revoked" &&
    !isNonEmptyString(authorization.revocationReference)
  ) {
    addIssue(
      issues,
      "authorization.revocationReference",
      "MISSING_REVOCATION_REFERENCE",
      "A revoked authorization requires a revocation reference.",
    );
  }
}

function validateCommonDecisionFields(
  record: UnknownRecord,
  issues: DecisionValidationIssue[],
): void {
  for (const property of [
    "id",
    "title",
    "description",
    "requestedBy",
  ] as const) {
    if (!isNonEmptyString(record[property])) {
      addIssue(
        issues,
        property,
        "REQUIRED_DECISION_FIELD",
        `${property} must be a non-empty string.`,
      );
    }
  }

  if (
    typeof record.category !== "string" ||
    !CATEGORY_VALUES.has(record.category)
  ) {
    addIssue(
      issues,
      "category",
      "INVALID_DECISION_CATEGORY",
      "Decision category is not supported.",
    );
  }

  if (
    typeof record.priority !== "string" ||
    !PRIORITY_VALUES.has(record.priority)
  ) {
    addIssue(
      issues,
      "priority",
      "INVALID_DECISION_PRIORITY",
      "Decision priority is not supported.",
    );
  }

  if (
    typeof record.status !== "string" ||
    !STATUS_VALUES.has(record.status)
  ) {
    addIssue(
      issues,
      "status",
      "INVALID_DECISION_STATUS",
      "Decision status is not supported.",
    );
  }

  for (const property of ["requestedAt", "createdAt", "updatedAt"] as const) {
    if (!isValidDate(record[property])) {
      addIssue(
        issues,
        property,
        "INVALID_DECISION_DATE",
        `${property} must be a valid date.`,
      );
    }
  }

  for (const property of ["assignedTo"] as const) {
    if (
      record[property] !== undefined &&
      !isNonEmptyString(record[property])
    ) {
      addIssue(
        issues,
        property,
        "INVALID_OPTIONAL_FIELD",
        `${property} must be a non-empty string when provided.`,
      );
    }
  }

  if (record.dueAt !== undefined && !isValidDate(record.dueAt)) {
    addIssue(
      issues,
      "dueAt",
      "INVALID_DUE_DATE",
      "dueAt must be a valid date when provided.",
    );
  }
}

/**
 * Validates a complete decision record received at a runtime boundary.
 * This function does not approve, authorize, or execute a decision.
 */
export function validateDecisionRecord(
  input: unknown,
): DecisionValidationResult {
  const issues: DecisionValidationIssue[] = [];

  if (!isRecord(input)) {
    addIssue(
      issues,
      "record",
      "INVALID_DECISION_RECORD",
      "Decision record must be an object.",
    );

    return { valid: false, issues };
  }

  validateCommonDecisionFields(input, issues);

  const evidenceIds = validateEvidence(input.evidence, issues);

  validateRisks(input.risks, issues);
  validateRecommendation(input.recommendation, evidenceIds, issues);
  validateAuthorization(input.authorization, issues);

  return {
    valid: issues.length === 0,
    issues,
  };
}

/**
 * Validates a new decision intake request before record creation.
 */
export function validateDecisionIntake(
  input: unknown,
): DecisionValidationResult {
  const issues: DecisionValidationIssue[] = [];

  if (!isRecord(input)) {
    addIssue(
      issues,
      "request",
      "INVALID_INTAKE_REQUEST",
      "Decision intake request must be an object.",
    );

    return { valid: false, issues };
  }

  for (const property of [
    "title",
    "description",
    "requestedBy",
  ] as const) {
    if (!isNonEmptyString(input[property])) {
      addIssue(
        issues,
        property,
        "REQUIRED_INTAKE_FIELD",
        `${property} must be a non-empty string.`,
      );
    }
  }

  if (
    typeof input.category !== "string" ||
    !CATEGORY_VALUES.has(input.category)
  ) {
    addIssue(
      issues,
      "category",
      "INVALID_INTAKE_CATEGORY",
      "Intake category is not supported.",
    );
  }

  if (input.evidence !== undefined) {
    validateEvidence(input.evidence, issues);
  }

  if (input.dueAt !== undefined && !isValidDate(input.dueAt)) {
    addIssue(
      issues,
      "dueAt",
      "INVALID_DUE_DATE",
      "dueAt must be a valid date when provided.",
    );
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}
