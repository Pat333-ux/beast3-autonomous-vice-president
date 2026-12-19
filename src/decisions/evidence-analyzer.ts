
import {
  type DecisionEvidence,
  type DecisionRecord,
} from "./decision-types";

export type EvidenceFindingSeverity =
  | "critical"
  | "warning"
  | "information";

export interface EvidenceFinding {
  code: string;
  severity: EvidenceFindingSeverity;
  evidenceId?: string;
  message: string;
  recommendedAction: string;
}

export interface EvidenceAnalysisResult {
  decisionId: string;
  analyzedAt: string;
  totalEvidence: number;
  verifiedEvidence: number;
  unverifiedEvidence: number;
  findings: EvidenceFinding[];
  readiness: "ready_for_review" | "additional_evidence_required";
  requiresHumanReview: true;
}

export interface EvidenceAnalyzerOptions {
  clock?: () => Date;
  minimumEvidence?: number;
}

function isNonEmptyString(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0
  );
}

function isValidDate(value: string): boolean {
  return (
    !Number.isNaN(Date.parse(value)) &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    )
  );
}

function hasValidEvidenceShape(
  evidence: unknown,
): evidence is DecisionEvidence {
  if (
    typeof evidence !== "object" ||
    evidence === null ||
    Array.isArray(evidence)
  ) {
    return false;
  }

  const item = evidence as Record<string, unknown>;

  return (
    isNonEmptyString(item.id) &&
    isNonEmptyString(item.reference) &&
    isNonEmptyString(item.description) &&
    isNonEmptyString(item.source) &&
    typeof item.collectedAt === "string" &&
    isValidDate(item.collectedAt) &&
    typeof item.verified === "boolean" &&
    [
      "document",
      "report",
      "database_record",
      "system_event",
      "external_reference",
      "other",
    ].includes(String(item.type))
  );
}

export class DecisionEvidenceAnalyzer {
  private readonly clock: () => Date;
  private readonly minimumEvidence: number;

  public constructor(
    options: EvidenceAnalyzerOptions = {},
  ) {
    const minimum = options.minimumEvidence ?? 1;

    if (
      !Number.isInteger(minimum) ||
      minimum < 0 ||
      minimum > 100
    ) {
      throw new Error(
        "minimumEvidence must be an integer between 0 and 100.",
      );
    }

    this.clock = options.clock ?? (() => new Date());
    this.minimumEvidence = minimum;
  }

  public analyze(
    input: unknown,
  ): EvidenceAnalysisResult {
    if (
      typeof input !== "object" ||
      input === null ||
      Array.isArray(input)
    ) {
      throw new Error(
        "Evidence analysis requires a decision record object.",
      );
    }

    const decision = input as Partial<DecisionRecord>;

    if (!isNonEmptyString(decision.id)) {
      throw new Error(
        "Evidence analysis requires a valid decision ID.",
      );
    }

    if (!Array.isArray(decision.evidence)) {
      throw new Error(
        "Decision evidence must be an array.",
      );
    }

    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      throw new Error(
        "The configured clock returned an invalid date.",
      );
    }

    const findings: EvidenceFinding[] = [];
    const seenIds = new Set<string>();
    const seenReferences = new Set<string>();

    let verifiedEvidence = 0;
    let unverifiedEvidence = 0;

    if (decision.evidence.length < this.minimumEvidence) {
      findings.push({
        code: "INSUFFICIENT_EVIDENCE",
        severity: "critical",
        message:
          `Decision contains ${decision.evidence.length} evidence items; ` +
          `${this.minimumEvidence} are required by this analyzer configuration.`,
        recommendedAction:
          "Collect and attach the required supporting evidence before advancing.",
      });
    }

    decision.evidence.forEach((item, index) => {
      if (!hasValidEvidenceShape(item)) {
        findings.push({
          code: "INVALID_EVIDENCE_RECORD",
          severity: "critical",
          message:
            `Evidence item at position ${index} has missing or invalid fields.`,
          recommendedAction:
            "Correct the evidence record and validate its source information.",
        });
        return;
      }

      if (seenIds.has(item.id)) {
        findings.push({
          code: "DUPLICATE_EVIDENCE_ID",
          severity: "critical",
          evidenceId: item.id,
          message:
            `Evidence identifier ${item.id} appears more than once.`,
          recommendedAction:
            "Assign unique identifiers to each evidence record.",
        });
      } else {
        seenIds.add(item.id);
      }

      const normalizedReference = item.reference.trim().toLowerCase();

      if (seenReferences.has(normalizedReference)) {
        findings.push({
          code: "DUPLICATE_EVIDENCE_REFERENCE",
          severity: "warning",
          evidenceId: item.id,
          message:
            "Another evidence item uses the same reference.",
          recommendedAction:
            "Confirm whether the repeated reference is intentional.",
        });
      } else {
        seenReferences.add(normalizedReference);
      }

      if (!item.verified) {
        unverifiedEvidence += 1;

        findings.push({
          code: "UNVERIFIED_EVIDENCE",
          severity: "warning",
          evidenceId: item.id,
          message:
            "Evidence has been submitted but has not been independently verified.",
          recommendedAction:
            "Have an authorized reviewer confirm the evidence against its source.",
        });
      } else {
        verifiedEvidence += 1;
      }

      if (
        Date.parse(item.collectedAt) >
        now.getTime()
      ) {
        findings.push({
          code: "FUTURE_COLLECTION_DATE",
          severity: "warning",
          evidenceId: item.id,
          message:
            "Evidence collection timestamp is later than the analysis time.",
          recommendedAction:
            "Confirm the timestamp and correct any clock or data-entry errors.",
        });
      }
    });

    if (decision.evidence.length === 0) {
      findings.push({
        code: "NO_SUPPORTING_EVIDENCE",
        severity: "critical",
        message:
          "No supporting evidence has been attached to this decision.",
        recommendedAction:
          "Attach relevant documentation or record why evidence is unavailable.",
      });
    }

    const hasCriticalFinding = findings.some(
      (finding) => finding.severity === "critical",
    );

    const readiness =
      hasCriticalFinding || unverifiedEvidence > 0
        ? "additional_evidence_required"
        : "ready_for_review";

    return {
      decisionId: decision.id,
      analyzedAt: now.toISOString(),
      totalEvidence: decision.evidence.length,
      verifiedEvidence,
      unverifiedEvidence,
      findings,
      readiness,
      requiresHumanReview: true,
    };
  }
}

export function createDecisionEvidenceAnalyzer(
  options: EvidenceAnalyzerOptions = {},
): DecisionEvidenceAnalyzer {
  return new DecisionEvidenceAnalyzer(options);
}
