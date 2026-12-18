
import {
  ExecutiveAvailabilityMonitor,
  AvailabilityAssessment
} from "./availability-monitor";

import {
  ExecutiveStatusManager
} from "./executive-status";

export type ContinuityMode =
  | "NORMAL"
  | "DELEGATED_OPERATIONS"
  | "MONITOR_ONLY"
  | "HUMAN_REVIEW"
  | "EMERGENCY_HOLD";

export interface ContinuityPolicy {
  allowRoutineDelegatedOperations: boolean;
  allowFinancialExecution: boolean;
  allowLegalCommitments: boolean;
  allowGovernanceAmendments: boolean;
  requireHumanReviewForHighRisk: boolean;
}

export interface ContinuityAssessment {
  mode: ContinuityMode;
  executiveAvailability: AvailabilityAssessment;
  permittedOperations: string[];
  prohibitedOperations: string[];
  requiresHumanReview: boolean;
  reason: string;
  assessedAt: string;
}

export interface ContinuityControllerOptions {
  availabilityMonitor: ExecutiveAvailabilityMonitor;
  statusManager: ExecutiveStatusManager;
  policy: ContinuityPolicy;
}

const HIGH_RISK_OPERATIONS = [
  "FINANCIAL_EXECUTION",
  "LEGAL_COMMITMENT",
  "GOVERNANCE_AMENDMENT",
  "OWNERSHIP_CHANGE",
  "EXECUTIVE_APPOINTMENT",
  "UNRESTRICTED_ACCOUNT_ACCESS"
];

export class ExecutiveContinuityController {
  private readonly availabilityMonitor: ExecutiveAvailabilityMonitor;
  private readonly statusManager: ExecutiveStatusManager;
  private readonly policy: ContinuityPolicy;

  constructor(options: ContinuityControllerOptions) {
    this.availabilityMonitor = options.availabilityMonitor;
    this.statusManager = options.statusManager;
    this.policy = options.policy;
  }

  assessContinuity(): ContinuityAssessment {
    const availability =
      this.availabilityMonitor.assessAvailability();

    const systemStatus =
      this.statusManager.getCurrentStatus();

    const prohibitedOperations = [
      ...HIGH_RISK_OPERATIONS
    ];

    const permittedOperations: string[] = [];

    if (
      availability.availability === "EMERGENCY" ||
      availability.availability === "UNKNOWN"
    ) {
      return this.createAssessment(
        "EMERGENCY_HOLD",
        availability,
        permittedOperations,
        prohibitedOperations,
        true,
        "Executive availability is unknown or emergency status is active. New delegated execution is held."
      );
    }

    if (
      systemStatus.status === "SUSPENDED" ||
      systemStatus.status === "UNAVAILABLE" ||
      systemStatus.status === "RECOVERY" ||
      systemStatus.status === "INITIALIZING" ||
      systemStatus.health === "CRITICAL"
    ) {
      return this.createAssessment(
        "MONITOR_ONLY",
        availability,
        permittedOperations,
        prohibitedOperations,
        true,
        "The Vice President system is not in a verified operational state."
      );
    }

    if (
      systemStatus.status !== "ACTIVE" ||
      systemStatus.health !== "HEALTHY"
    ) {
      return this.createAssessment(
        "HUMAN_REVIEW",
        availability,
        permittedOperations,
        prohibitedOperations,
        true,
        "System restrictions require human review."
      );
    }

    if (availability.availability === "AVAILABLE") {
      return this.createAssessment(
        "NORMAL",
        availability,
        permittedOperations,
        prohibitedOperations,
        false,
        "Executive availability is confirmed. Normal governance controls remain in effect."
      );
    }

    if (
      availability.availability === "UNAVAILABLE" &&
      this.policy.allowRoutineDelegatedOperations
    ) {
      permittedOperations.push(
        "LOW_RISK_ROUTINE_OPERATIONS",
        "MONITORING",
        "REPORTING",
        "NOTIFICATIONS",
        "PREVIOUSLY_AUTHORIZED_WORKFLOWS"
      );

      return this.createAssessment(
        "DELEGATED_OPERATIONS",
        availability,
        permittedOperations,
        prohibitedOperations,
        this.policy.requireHumanReviewForHighRisk,
        "Only explicitly delegated routine operations are eligible to continue."
      );
    }

    return this.createAssessment(
      "HUMAN_REVIEW",
      availability,
      permittedOperations,
      prohibitedOperations,
      true,
      "No applicable continuity authorization permits delegated operations."
    );
  }

  isOperationPermitted(
    operation: string,
    assessment = this.assessContinuity()
  ): boolean {
    if (!operation.trim()) {
      return false;
    }

    if (
      HIGH_RISK_OPERATIONS.includes(
        operation.toUpperCase()
      )
    ) {
      return false;
    }

    if (
      assessment.mode === "NORMAL"
    ) {
      return true;
    }

    if (
      assessment.mode !== "DELEGATED_OPERATIONS"
    ) {
      return false;
    }

    return assessment.permittedOperations.includes(operation);
  }

  private createAssessment(
    mode: ContinuityMode,
    executiveAvailability: AvailabilityAssessment,
    permittedOperations: string[],
    prohibitedOperations: string[],
    requiresHumanReview: boolean,
    reason: string
  ): ContinuityAssessment {
    return {
      mode,
      executiveAvailability,
      permittedOperations: [...permittedOperations],
      prohibitedOperations: [...prohibitedOperations],
      requiresHumanReview,
      reason,
      assessedAt: new Date().toISOString()
    };
  }
}
