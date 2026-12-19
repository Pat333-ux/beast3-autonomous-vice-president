
import {
  type DecisionPriority,
  type DecisionPriorityAssessment,
  type DecisionPriorityFactors,
} from "./decision-types";

export interface PriorityEngineOptions {
  clock?: () => Date;
  thresholds?: {
    critical: number;
    high: number;
    medium: number;
  };
}

export interface PriorityAssessmentResult {
  success: boolean;
  assessment?: DecisionPriorityAssessment;
  errors: string[];
}

const DEFAULT_THRESHOLDS = {
  critical: 85,
  high: 65,
  medium: 35,
};

const FACTOR_WEIGHTS: Record<
  keyof DecisionPriorityFactors,
  number
> = {
  urgency: 0.25,
  operationalImpact: 0.25,
  serviceInterruptionRisk: 0.2,
  regulatoryDeadlineRisk: 0.2,
  dependencyImpact: 0.1,
};

function validateFactors(
  factors: unknown,
): factors is DecisionPriorityFactors {
  if (
    typeof factors !== "object" ||
    factors === null ||
    Array.isArray(factors)
  ) {
    return false;
  }

  const candidate = factors as Record<string, unknown>;

  return Object.keys(FACTOR_WEIGHTS).every((key) => {
    const value = candidate[key];

    return (
      typeof value === "number" &&
      Number.isFinite(value) &&
      value >= 0 &&
      value <= 100
    );
  });
}

function validateThresholds(
  thresholds: PriorityEngineOptions["thresholds"],
): boolean {
  if (!thresholds) {
    return true;
  }

  const values = [
    thresholds.critical,
    thresholds.high,
    thresholds.medium,
  ];

  if (
    values.some(
      (value) =>
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0 ||
        value > 100,
    )
  ) {
    return false;
  }

  return (
    thresholds.critical > thresholds.high &&
    thresholds.high > thresholds.medium
  );
}

function calculateScore(
  factors: DecisionPriorityFactors,
): number {
  const weightedScore =
    factors.urgency * FACTOR_WEIGHTS.urgency +
    factors.operationalImpact * FACTOR_WEIGHTS.operationalImpact +
    factors.serviceInterruptionRisk *
      FACTOR_WEIGHTS.serviceInterruptionRisk +
    factors.regulatoryDeadlineRisk *
      FACTOR_WEIGHTS.regulatoryDeadlineRisk +
    factors.dependencyImpact * FACTOR_WEIGHTS.dependencyImpact;

  return Math.round(weightedScore * 100) / 100;
}

function determinePriority(
  score: number,
  thresholds: {
    critical: number;
    high: number;
    medium: number;
  },
): DecisionPriority {
  if (score >= thresholds.critical) {
    return "critical";
  }

  if (score >= thresholds.high) {
    return "high";
  }

  if (score >= thresholds.medium) {
    return "medium";
  }

  return "low";
}

function explainAssessment(
  factors: DecisionPriorityFactors,
  score: number,
  priority: DecisionPriority,
): string {
  const rankedFactors = Object.entries(factors)
    .sort((a, b) => b[1] - a[1])
    .filter((entry) => entry[1] >= 50);

  const factorNames: Record<string, string> = {
    urgency: "urgency",
    operationalImpact: "operational impact",
    serviceInterruptionRisk: "service interruption risk",
    regulatoryDeadlineRisk: "regulatory deadline risk",
    dependencyImpact: "dependency impact",
  };

  const mainDrivers =
    rankedFactors.length > 0
      ? rankedFactors
          .map(([key]) => factorNames[key] ?? key)
          .join(", ")
      : "no individual factor above the elevated-risk threshold";

  return (
    `Calculated score: ${score}/100. ` +
    `Assigned priority: ${priority}. ` +
    `Primary assessment drivers: ${mainDrivers}. ` +
    "This is an automated recommendation requiring appropriate human review."
  );
}

export class DecisionPriorityEngine {
  private readonly clock: () => Date;
  private readonly thresholds: {
    critical: number;
    high: number;
    medium: number;
  };

  public constructor(options: PriorityEngineOptions = {}) {
    if (!validateThresholds(options.thresholds)) {
      throw new Error(
        "Priority thresholds must be valid and strictly descending.",
      );
    }

    this.clock = options.clock ?? (() => new Date());
    this.thresholds = {
      ...DEFAULT_THRESHOLDS,
      ...options.thresholds,
    };
  }

  public assess(
    input: unknown,
  ): PriorityAssessmentResult {
    if (!validateFactors(input)) {
      return {
        success: false,
        errors: [
          "All five priority factors must be numbers between 0 and 100.",
        ],
      };
    }

    const factors: DecisionPriorityFactors = {
      urgency: input.urgency,
      operationalImpact: input.operationalImpact,
      serviceInterruptionRisk: input.serviceInterruptionRisk,
      regulatoryDeadlineRisk: input.regulatoryDeadlineRisk,
      dependencyImpact: input.dependencyImpact,
    };

    const score = calculateScore(factors);
    const priority = determinePriority(
      score,
      this.thresholds,
    );

    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      return {
        success: false,
        errors: ["The configured clock returned an invalid date."],
      };
    }

    const assessment: DecisionPriorityAssessment = {
      priority,
      score,
      factors,
      explanation: explainAssessment(
        factors,
        score,
        priority,
      ),
      assessedAt: now.toISOString(),
    };

    return {
      success: true,
      assessment,
      errors: [],
    };
  }
}

export function createDecisionPriorityEngine(
  options: PriorityEngineOptions = {},
): DecisionPriorityEngine {
  return new DecisionPriorityEngine(options);
}
