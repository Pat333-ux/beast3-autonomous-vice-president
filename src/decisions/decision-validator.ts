
import {
  AUTHORIZATION_STATUSES,
  DECISION_CATEGORIES,
  DECISION_EVIDENCE_TYPES,
  DECISION_PRIORITIES,
  DECISION_STATUSES,
  type DecisionAuthorization,
  type DecisionEvidence,
  type DecisionIntakeRequest,
  type DecisionRecord,
  type DecisionRisk,
  type DecisionValidationIssue,
  type DecisionValidationResult,
} from "./decision-types";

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

function isOptionalString(value: unknown): boolean {
  return value === undefined || isNonEmptyString(value);
}

function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || value.trim().length === 0) {
    return false;
  }

  const isoPattern =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

  if (!isoPattern.test(value)) {
    return false;
  }

  return !Number.isNaN(Date.parse(value));
}

function addIssue(
  issues: DecisionValidationIssue[],
  field: string,
  code: string,
  message: string,
): void {
  issues.push({ field, code, message });
}

function validateRequiredString(
  value: unknown,
  field: string,
  issues: DecisionValidationIssue[],
): void {
  if (!isNonEmptyString(value)) {
    addIssue(
      issues,
      field,
      "REQUIRED_STRING",
      `${field} must be a non-empty string.`,
    );
  }
}

function validateOptionalDate(
  value: unknown,
  field: string,
  issues: DecisionValidationIssue[],
): void {
  if (value !== undefined && !isIsoDate(value)) {
    addIssue(
      issues,
      field,
      "INVALID_DATE",
      `${field} must be a valid ISO 8601 date and time.`,
    );
  }
}

function validateRequiredDate(
  value: unknown,
  field: string,
  issues: DecisionValidationIssue[],
): void {
  if (!isIsoDate(value)) {
    addIssue(
      issues,
      field,
      "INVALID_DATE",
      `${field} must be a valid ISO 8601 date and time.`,
    );
  }
}

function validateEvidence(
  evidence: unknown,
  issues: DecisionValidationIssue[],
): string[] {
  const evidenceIds: string[] = [];

  if (!Array.isArray(evidence)) {
    addIssue(
      issues,
      "evidence",
      "INVALID_EVIDENCE_LIST",
      "Evidence must be an array.",
    );
    return evidenceIds;
  }

  const seenIds = new Set<string>();

  evidence.forEach((item, index) => {
    const field = `evidence[${index}]`;

    if (!isRecord(item)) {
      addIssue(
        issues,
        field,
        "INVALID_EVIDENCE",
        "Each evidence item must be an object.",
      );
      return;
    }

    validateRequiredString(item.id, `${field}.id`, issues);
    validateRequiredString(item.reference, `${field}.reference`, issues);
    validateRequiredString(
      item.description,
      `${field}.description`,
      issues,
    );
    validateRequiredString(item.source, `${field}.source`, issues);
    validateRequiredDate(item.collectedAt, `${field}.collectedAt`, issues);

    if (
      typeof item.type !== "string" ||
      !DECISION_EVIDENCE_TYPES.includes(
        item.type as DecisionEvidence["type"],
      )
    ) {
      addIssue(
        issues,
        `${field}.type`,
        "INVALID_EVIDENCE_TYPE",
        "Evidence type is not supported.",
      );
    }

    if (typeof item.verified !== "boolean") {
      addIssue(
        issues,
        `${field}.verified`,
        "INVALID_VERIFICATION_FLAG",
        "Evidence verified must be a Boolean value.",
      );
    }

    if (isNonEmptyString(item.id)) {
      if (seenIds.has(item.id)) {
        addIssue(
          issues,
          `${field}.id`,
          "DUPLICATE_EVIDENCE_ID",
          `Evidence ID "${item.id}" appears more than once.`,
        );
      } else {
        seenIds.add(item.id);
        evidenceIds.push(item.id);
      }
    }
  });

  return evidenceIds;
}

function validateRiskList(
  risks: unknown,
  field: string,
  issues: DecisionValidationIssue[],
): void {
  if (!Array.isArray(risks)) {
    addIssue(
      issues,
      field,
      "INVALID_RISK_LIST",
      `${field} must be an array.`,
    );
    return;
  }

  risks.forEach((risk, index) => {
    const riskField = `${field}[${index}]`;

    if (!isRecord(risk)) {
      addIssue(
        issues,
        riskField,
        "INVALID_RISK",
        "Each risk must be an object.",
      );
      return;
    }

    validateRequiredString(
      risk.category,
      `${riskField}.category`,
      issues,
    );
    validateRequiredString(
      risk.description,
      `${riskField}.description`,
      issues,
    );

    if (
      typeof risk.severity !== "string" ||
      !DECISION_PRIORITIES.includes(
        risk.severity as DecisionRisk["severity"],
      )
    ) {
      addIssue(
        issues,
        `${riskField}.severity`,
        "INVALID_RISK_SEVERITY",
        "Risk severity must be critical, high, medium, or low.",
      );
    }

    if (
      !["low", "medium", "high"].includes(String(risk.likelihood))
    ) {
      addIssue(
        issues,
        `${riskField}.likelihood`,
        "INVALID_RISK_LIKELIHOOD",
        "Risk likelihood must be low, medium, or high.",
      );
    }

    if (!isOptionalString(risk.mitigation)) {
      addIssue(
        issues,
        `${riskField}.mitigation`,
        "INVALID_MITIGATION",
        "Risk mitigation must be a non-empty string when provided.",
      );
    }
  });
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
    !AUTHORIZATION_STATUSES.includes(
      authorization.status as DecisionAuthorization["status"],
    )
  ) {
    addIssue(
      issues,
      "authorization.status",
      "INVALID_AUTHORIZATION_STATUS",
      "Authorization status is not supported.",
    );
  }

  if (!isOptionalString(authorization.assignedReviewerId)) {
    addIssue(
      issues,
      "authorization.assignedReviewerId",
      "INVALID_REVIEWER_ID",
      "Assigned reviewer ID must be a non-empty string when provided.",
    );
  }

  if (!isOptionalString(authorization.reviewerIdentity)) {
    addIssue(
      issues,
      "authorization.reviewerIdentity",
      "INVALID_REVIEWER_IDENTITY",
      "Reviewer identity must be a non-empty string when provided.",
    );
  }

  if (!isOptionalString(authorization.authorizationReference)) {
    addIssue(
      issues,
      "authorization.authorizationReference",
      "INVALID_AUTHORIZATION_REFERENCE",
      "Authorization reference must be a non-empty string when provided.",
    );
  }

  if (!isOptionalString(authorization.revocationReference)) {
    addIssue(
      issues,
      "authorization.revocationReference",
      "INVALID_REVOCATION_REFERENCE",
      "Revocation reference must be a non-empty string when provided.",
    );
  }

  validateOptionalDate(
    authorization.approvedAt,
    "authorization.approvedAt",
    issues,
  );
  validateOptionalDate(
    authorization.expiresAt,
    "authorization.expiresAt",
    issues,
  );

  if (
    authorization.status === "approved" &&
    !isIsoDate(authorization.approvedAt)
  ) {
    addIssue(
      issues,
      "authorization.approvedAt",
      "APPROVAL_TIMESTAMP_REQUIRED",
      "An approved authorization must include an approval timestamp.",
    );
  }

  if (
    authorization.status === "revoked" &&
    !isNonEmptyString(authorization.revocationReference)
  ) {
    addIssue(
      issues,
      "authorization.revocationReference",
      "REVOCATION_REFERENCE_REQUIRED",
      "A revoked authorization must include a revocation reference.",
    );
  }
}

function validateRecommendation(
  recommendation: unknown,
  evidenceIds: string[],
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

  validateRequiredString(
    recommendation.summary,
    "recommendation.summary",
    issues,
  );
  validateRequiredString(
    recommendation.rationale,
    "recommendation.rationale",
    issues,
  );
  validateRequiredDate(
    recommendation.generatedAt,
    "recommendation.generatedAt",
    issues,
  );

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
      } else if (!evidenceIds.includes(id)) {
        addIssue(
          issues,
          `recommendation.supportingEvidenceIds[${index}]`,
          "UNKNOWN_EVIDENCE_REFERENCE",
          `Supporting evidence ID "${id}" does not exist in this decision.`,
        );
      }
    });
  }

  validateRiskList(
    recommendation.identifiedRisks,
    "recommendation.identifiedRisks",
    issues,
  );

  if (!Array.isArray(recommendation.limitations)) {
    addIssue(
      issues,
      "recommendation.limitations",
      "INVALID_LIMITATIONS",
      "Recommendation limitations must be an array.",
    );
  } else {
    recommendation.limitations.forEach((limitation, index) => {
      if (!isNonEmptyString(limitation)) {
        addIssue(
          issues,
          `recommendation.limitations[${index}]`,
          "INVALID_LIMITATION",
          "Each limitation must be a non-empty string.",
        );
      }
    });
  }

  if (typeof recommendation.requiresHumanReview !== "boolean") {
    addIssue(
      issues,
      "recommendation.requiresHumanReview",
      "INVALID_HUMAN_REVIEW_FLAG",
      "requiresHumanReview must be a Boolean value.",
    );
  }
}

function resultFromIssues(
  issues: DecisionValidationIssue[],
): DecisionValidationResult {
  return {
    valid: issues.length === 0,
    issues,
  };
}

export function validateDecisionIntake(
  input: unknown,
): DecisionValidationResult {
  const issues: DecisionValidationIssue[] = [];

  if (!isRecord(input)) {
    addIssue(
      issues,
      "request",
      "INVALID_REQUEST",
      "Decision intake request must be an object.",
    );
    return resultFromIssues(issues);
  }

  validateRequiredString(input.title, "title", issues);
  validateRequiredString(input.description, "description", issues);
  validateRequiredString(input.requestedBy, "requestedBy", issues);

  if (
    typeof input.category !== "string" ||
    !DECISION_CATEGORIES.includes(
      input.category as DecisionIntakeRequest["category"],
    )
  ) {
    addIssue(
      issues,
      "category",
      "INVALID_CATEGORY",
      "Decision category is not supported.",
    );
  }

  if (input.evidence !== undefined) {
    validateEvidence(input.evidence, issues);
  }

  validateOptionalDate(input.dueAt, "dueAt", issues);

  return resultFromIssues(issues);
}

export function validateDecisionRecord(
  input: unknown,
): DecisionValidationResult {
  const issues: DecisionValidationIssue[] = [];

  if (!isRecord(input)) {
    addIssue(
      issues,
      "record",
      "INVALID_RECORD",
      "Decision record must be an object.",
    );
    return resultFromIssues(issues);
  }

  validateRequiredString(input.id, "id", issues);
  validateRequiredString(input.title, "title", issues);
  validateRequiredString(input.description, "description", issues);
  validateRequiredString(input.requestedBy, "requestedBy", issues);

  validateRequiredDate(input.requestedAt, "requestedAt", issues);
  validateRequiredDate(input.createdAt, "createdAt", issues);
  validateRequiredDate(input.updatedAt, "updatedAt", issues);

  if (
    typeof input.category !== "string" ||
    !DECISION_CATEGORIES.includes(
      input.category as DecisionRecord["category"],
    )
  ) {
    addIssue(
      issues,
      "category",
      "INVALID_CATEGORY",
      "Decision category is not supported.",
    );
  }

  if (
    typeof input.priority !== "string" ||
    !DECISION_PRIORITIES.includes(
      input.priority as DecisionRecord["priority"],
    )
  ) {
    addIssue(
      issues,
      "priority",
      "INVALID_PRIORITY",
      "Decision priority must be critical, high, medium, or low.",
    );
  }

  if (
    typeof input.status !== "string" ||
    !DECISION_STATUSES.includes(
      input.status as DecisionRecord["status"],
    )
  ) {
    addIssue(
      issues,
      "status",
      "INVALID_STATUS",
      "Decision status is not supported.",
    );
  }

  if (!isOptionalString(input.assignedTo)) {
    addIssue(
      issues,
      "assignedTo",
      "INVALID_ASSIGNEE",
      "Assigned user must be a non-empty string when provided.",
    );
  }

  validateOptionalDate(input.dueAt, "dueAt", issues);

  const evidenceIds = validateEvidence(input.evidence, issues);

  validateRiskList(input.risks, "risks", issues);
  validateRecommendation(input.recommendation, evidenceIds, issues);
  validateAuthorization(input.authorization, issues);

  return resultFromIssues(issues);
}
