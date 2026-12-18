
import {
  GovernanceValidator,
  GovernanceValidationResult
} from "../governance/governance-validator";

export type ExecutiveStatus =
  | "INITIALIZING"
  | "ACTIVE"
  | "LIMITED"
  | "SUSPENDED"
  | "UNAVAILABLE";

export type ExecutiveDecision =
  | "APPROVE"
  | "REJECT"
  | "ESCALATE"
  | "MONITOR_ONLY";

export interface ExecutiveDirective {
  directiveId: string;
  actorId: string;
  operation: string;
  policyId: string;
  policyVersion?: string;
  humanApprovalVerified: boolean;
  delegationVerified: boolean;
  requestedAt: string;
  metadata?: Record<string, string>;
}

export interface ExecutiveDecisionRecord {
  directiveId: string;
  decision: ExecutiveDecision;
  reason: string;
  governance: GovernanceValidationResult;
  decidedAt: string;
}

export interface VicePresidentOptions {
  executiveName: string;
  organizationName: string;
  requireHumanApproval?: boolean;
  allowAutomaticExecution?: boolean;
}

export class AutonomousVicePresident {
  private status: ExecutiveStatus = "INITIALIZING";

  private readonly executiveName: string;
  private readonly organizationName: string;
  private readonly governance: GovernanceValidator;
  private readonly allowAutomaticExecution: boolean;

  private readonly decisionHistory: ExecutiveDecisionRecord[] = [];

  constructor(
    governance: GovernanceValidator,
    options: VicePresidentOptions
  ) {
    if (!options.executiveName?.trim()) {
      throw new Error("Executive name is required.");
    }

    if (!options.organizationName?.trim()) {
      throw new Error("Organization name is required.");
    }

    this.governance = governance;
    this.executiveName = options.executiveName;
    this.organizationName = options.organizationName;

    this.allowAutomaticExecution =
      options.allowAutomaticExecution ?? false;

    this.status = "ACTIVE";
  }

  getStatus(): ExecutiveStatus {
    return this.status;
  }

  getExecutiveIdentity(): {
    executiveName: string;
    organizationName: string;
    systemRole: string;
  } {
    return {
      executiveName: this.executiveName,
      organizationName: this.organizationName,
      systemRole: "Delegated Autonomous Vice President System"
    };
  }

  setStatus(status: ExecutiveStatus): void {
    this.status = status;
  }

  processDirective(
    directive: ExecutiveDirective
  ): ExecutiveDecisionRecord {
    if (this.status === "SUSPENDED" ||
        this.status === "UNAVAILABLE") {
      return this.recordDecision(
        directive.directiveId,
        "REJECT",
        "Executive system is suspended or unavailable.",
        this.createUnavailableResult(directive)
      );
    }

    if (this.status === "INITIALIZING") {
      return this.recordDecision(
        directive.directiveId,
        "MONITOR_ONLY",
        "Executive system has not completed initialization.",
        this.createUnavailableResult(directive)
      );
    }

    const validation = this.governance.validate({
      actorId: directive.actorId,
      policyId: directive.policyId,
      requiredPolicyVersion: directive.policyVersion,
      operation: directive.operation,
      humanApprovalVerified: directive.humanApprovalVerified,
      delegationVerified: directive.delegationVerified
    });

    if (validation.status === "INVALID") {
      return this.recordDecision(
        directive.directiveId,
        "REJECT",
        "Critical governance validation failed.",
        validation
      );
    }

    if (validation.status === "REQUIRES_HUMAN_REVIEW") {
      return this.recordDecision(
        directive.directiveId,
        "ESCALATE",
        "Governance requirements require human review.",
        validation
      );
    }

    if (!this.allowAutomaticExecution) {
      return this.recordDecision(
        directive.directiveId,
        "MONITOR_ONLY",
        "Validation passed, but automatic execution is disabled.",
        validation
      );
    }

    return this.recordDecision(
      directive.directiveId,
      "APPROVE",
      "Governance validation passed and the directive is eligible for downstream execution.",
      validation
    );
  }

  getDecisionHistory(): ExecutiveDecisionRecord[] {
    return this.decisionHistory.map((record) => ({
      ...record,
      governance: {
        ...record.governance,
        checks: record.governance.checks.map((check) => ({
          ...check
        }))
      }
    }));
  }

  private recordDecision(
    directiveId: string,
    decision: ExecutiveDecision,
    reason: string,
    governance: GovernanceValidationResult
  ): ExecutiveDecisionRecord {
    const record: ExecutiveDecisionRecord = {
      directiveId,
      decision,
      reason,
      governance,
      decidedAt: new Date().toISOString()
    };

    this.decisionHistory.push(record);

    return record;
  }

  private createUnavailableResult(
    directive: ExecutiveDirective
  ): GovernanceValidationResult {
    return {
      status: "INVALID",
      authorizedToProceed: false,
      actorId: directive.actorId,
      policyId: directive.policyId,
      checks: [
        {
          checkId: "EXECUTIVE_STATUS",
          name: "Executive system availability",
          passed: false,
          severity: "CRITICAL",
          message: "Executive system cannot authorize this directive."
        }
      ],
      validatedAt: new Date().toISOString()
    };
  }
}
