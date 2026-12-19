
import { randomUUID } from "node:crypto";

export type HIPAAOperation =
  | "ACCESS"
  | "CREATE"
  | "UPDATE"
  | "DISCLOSE"
  | "EXPORT"
  | "DELETE";

export type HIPAADataType =
  | "PHI"
  | "LIMITED_DATA_SET"
  | "DEIDENTIFIED"
  | "NON_HEALTH_PERSONAL_DATA";

export type HIPAAPurpose =
  | "TREATMENT"
  | "PAYMENT"
  | "HEALTHCARE_OPERATIONS"
  | "PUBLIC_HEALTH"
  | "INDIVIDUAL_AUTHORIZATION"
  | "OTHER_PERMITTED_PURPOSE";

export type HIPAAGateDecision =
  | "ALLOW"
  | "DENY"
  | "HUMAN_REVIEW_REQUIRED";

export interface HIPAAActor {
  actorId: string;
  workforceMember: boolean;
  identityVerified: boolean;
  role: string;
  department: string;
  trainingCurrent: boolean;
  authorizationReference?: string;
}

export interface HIPAAResource {
  resourceId: string;
  dataType: HIPAADataType;
  ownerDepartment: string;
  permittedRoles: string[];
  permittedOperations: HIPAAOperation[];
  minimumNecessaryFields: string[];
}

export interface HIPAAOperationRequest {
  actor: HIPAAActor;
  resource: HIPAAResource;
  operation: HIPAAOperation;
  purpose: HIPAAPurpose;
  requestedFields: string[];
  individualAuthorizationVerified?: boolean;
  disclosureRecipient?: string;
  disclosureAgreementVerified?: boolean;
}

export interface HIPAAGateResult {
  decision: HIPAAGateDecision;
  gateId: string;
  reasons: string[];
  evaluatedAt: string;
  policyVersion: string;
}

export interface HIPAAPolicyConfig {
  enabled: boolean;
  requireVerifiedIdentity: boolean;
  requireCurrentTraining: boolean;
  requireWorkforceAuthorization: boolean;
  requireHumanReviewForDisclosure: boolean;
  requireHumanReviewForDeletion: boolean;
  allowDeidentifiedDataWithoutPHIGates: boolean;
}

const DEFAULT_CONFIG: HIPAAPolicyConfig = {
  enabled: true,
  requireVerifiedIdentity: true,
  requireCurrentTraining: true,
  requireWorkforceAuthorization: true,
  requireHumanReviewForDisclosure: true,
  requireHumanReviewForDeletion: true,
  allowDeidentifiedDataWithoutPHIGates: true
};

export class HIPAAPolicyGates {
  private readonly config: HIPAAPolicyConfig;
  private readonly policyVersion = "1.0.0";

  constructor(
    config: Partial<HIPAAPolicyConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  evaluate(
    request: HIPAAOperationRequest
  ): HIPAAGateResult {
    const reasons: string[] = [];

    const result = (
      decision: HIPAAGateDecision
    ): HIPAAGateResult => ({
      decision,
      gateId: randomUUID(),
      reasons,
      evaluatedAt: new Date().toISOString(),
      policyVersion: this.policyVersion
    });

    if (!this.config.enabled) {
      reasons.push("HIPAA policy gates are disabled.");
      return result("DENY");
    }

    const {
      actor,
      resource,
      operation,
      purpose
    } = request;

    if (
      resource.dataType === "DEIDENTIFIED" &&
      this.config.allowDeidentifiedDataWithoutPHIGates
    ) {
      reasons.push(
        "Deidentified data is routed to the applicable non-PHI policy controls."
      );
      return result("HUMAN_REVIEW_REQUIRED");
    }

    if (
      this.config.requireVerifiedIdentity &&
      !actor.identityVerified
    ) {
      reasons.push("Verified actor identity is required.");
      return result("DENY");
    }

    if (
      this.config.requireWorkforceAuthorization &&
      !actor.workforceMember
    ) {
      reasons.push(
        "Verified workforce or separately authorized access is required."
      );
      return result("DENY");
    }

    if (
      this.config.requireCurrentTraining &&
      !actor.trainingCurrent
    ) {
      reasons.push(
        "Current privacy and security training is required."
      );
      return result("DENY");
    }

    if (
      !actor.authorizationReference?.trim()
    ) {
      reasons.push(
        "A verified authorization reference is required."
      );
      return result("DENY");
    }

    if (
      !resource.permittedOperations.includes(operation)
    ) {
      reasons.push(
        "Operation is not permitted for this resource."
      );
      return result("DENY");
    }

    if (
      resource.permittedRoles.length > 0 &&
      !resource.permittedRoles.includes(actor.role)
    ) {
      reasons.push("Actor role is not permitted.");
      return result("DENY");
    }

    if (
      actor.department !== resource.ownerDepartment
    ) {
      reasons.push(
        "Actor department does not match resource ownership."
      );
      return result("DENY");
    }

    if (
      request.requestedFields.length === 0 &&
      operation !== "DELETE"
    ) {
      reasons.push("Requested data fields must be specified.");
      return result("DENY");
    }

    const allowedFields = new Set(
      resource.minimumNecessaryFields
    );

    const unauthorizedFields =
      request.requestedFields.filter(
        (field) => !allowedFields.has(field)
      );

    if (unauthorizedFields.length > 0) {
      reasons.push(
        "Requested fields exceed the configured minimum-necessary scope."
      );
      return result("DENY");
    }

    if (
      purpose === "INDIVIDUAL_AUTHORIZATION" &&
      !request.individualAuthorizationVerified
    ) {
      reasons.push(
        "Individual authorization must be independently verified."
      );
      return result("DENY");
    }

    if (
      operation === "DISCLOSE" ||
      operation === "EXPORT"
    ) {
      if (!request.disclosureRecipient?.trim()) {
        reasons.push(
          "Disclosure recipient must be identified."
        );
        return result("DENY");
      }

      if (
        !request.disclosureAgreementVerified
      ) {
        reasons.push(
          "Required disclosure agreement or permission has not been verified."
        );
        return result("DENY");
      }

      if (this.config.requireHumanReviewForDisclosure) {
        reasons.push(
          "Disclosure or export requires separate human review."
        );
        return result("HUMAN_REVIEW_REQUIRED");
      }
    }

    if (
      operation === "DELETE" &&
      this.config.requireHumanReviewForDeletion
    ) {
      reasons.push(
        "Deletion of health-related records requires human review."
      );
      return result("HUMAN_REVIEW_REQUIRED");
    }

    reasons.push(
      "Configured HIPAA policy checks passed; downstream authorization and audit controls remain mandatory."
    );

    return result("ALLOW");
  }
}
