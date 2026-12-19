
export const DECISION_CATEGORIES = [
  "administrative_operations",
  "program_coordination",
  "resource_allocation",
  "compliance_risk",
  "financial_review",
  "personnel_administration",
  "technology_operations",
  "governance",
  "legal_regulatory",
  "emergency_coordination",
] as const;

export type DecisionCategory =
  (typeof DECISION_CATEGORIES)[number];

export const DECISION_PRIORITIES = [
  "critical",
  "high",
  "medium",
  "low",
] as const;

export type DecisionPriority =
  (typeof DECISION_PRIORITIES)[number];

export const DECISION_STATUSES = [
  "received",
  "under_review",
  "evidence_required",
  "recommendation_ready",
  "awaiting_authorization",
  "approved",
  "rejected",
  "returned",
  "closed",
] as const;

export type DecisionStatus =
  (typeof DECISION_STATUSES)[number];

export const AUTHORIZATION_STATUSES = [
  "not_required",
  "pending",
  "approved",
  "rejected",
  "expired",
  "revoked",
] as const;

export type AuthorizationStatus =
  (typeof AUTHORIZATION_STATUSES)[number];

export const DECISION_EVIDENCE_TYPES = [
  "document",
  "report",
  "database_record",
  "system_event",
  "external_reference",
  "other",
] as const;

export type DecisionEvidenceType =
  (typeof DECISION_EVIDENCE_TYPES)[number];

export interface DecisionEvidence {
  id: string;
  type: DecisionEvidenceType;
  reference: string;
  description: string;
  source: string;
  collectedAt: string;
  verified: boolean;
}

export interface DecisionRisk {
  category: string;
  description: string;
  severity: DecisionPriority;
  likelihood: "low" | "medium" | "high";
  mitigation?: string;
}

export interface DecisionRecommendation {
  summary: string;
  rationale: string;
  supportingEvidenceIds: string[];
  identifiedRisks: DecisionRisk[];
  limitations: string[];
  generatedAt: string;
  requiresHumanReview: boolean;
}

export interface DecisionAuthorization {
  status: AuthorizationStatus;
  assignedReviewerId?: string;
  reviewerIdentity?: string;
  authorizationReference?: string;
  approvedAt?: string;
  expiresAt?: string;
  revocationReference?: string;
}

export interface DecisionRecord {
  id: string;
  title: string;
  description: string;
  category: DecisionCategory;
  priority: DecisionPriority;
  status: DecisionStatus;

  requestedBy: string;
  requestedAt: string;

  evidence: DecisionEvidence[];
  risks: DecisionRisk[];

  recommendation?: DecisionRecommendation;
  authorization: DecisionAuthorization;

  assignedTo?: string;
  dueAt?: string;

  createdAt: string;
  updatedAt: string;
}

export interface DecisionValidationIssue {
  field: string;
  code: string;
  message: string;
}

export interface DecisionValidationResult {
  valid: boolean;
  issues: DecisionValidationIssue[];
}

export interface DecisionPriorityFactors {
  urgency: number;
  operationalImpact: number;
  serviceInterruptionRisk: number;
  regulatoryDeadlineRisk: number;
  dependencyImpact: number;
}

export interface DecisionPriorityAssessment {
  priority: DecisionPriority;
  score: number;
  factors: DecisionPriorityFactors;
  explanation: string[];
  assessedAt: string;
}

export interface DecisionIntakeRequest {
  title: string;
  description: string;
  category: DecisionCategory;
  requestedBy: string;
  evidence?: DecisionEvidence[];
  dueAt?: string;
}

export interface DecisionAuditEvent {
  id: string;
  decisionId: string;
  eventType:
    | "created"
    | "validated"
    | "priority_assessed"
    | "evidence_added"
    | "recommendation_generated"
    | "authorization_requested"
    | "authorization_recorded"
    | "status_changed";
  actorId: string;
  occurredAt: string;
  details: Record<string, string | number | boolean>;
}

export interface DecisionEngineSummary {
  totalDecisions: number;
  byStatus: Record<DecisionStatus, number>;
  byPriority: Record<DecisionPriority, number>;
  pendingAuthorization: number;
  evidenceRequired: number;
  generatedAt: string;
}
