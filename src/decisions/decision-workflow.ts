
/**
 * BEAST System 3.0
 * Executive Decision Workflow
 *
 * Phase 7: Integration, Verification, and Production Hardening
 *
 * Coordinates decision intake, evidence review, recommendations,
 * authorization routing, and persistent decision records.
 *
 * GOVERNANCE BOUNDARIES:
 * - Recommendations are not approvals.
 * - AI-generated assessments cannot exercise reserved authority.
 * - Approval requires independent authority verification.
 * - Execution of approved decisions requires a separate,
 *   appropriately authorized execution process.
 */

import type {
  DecisionAuditEvent,
  DecisionEvidence,
  DecisionIntakeRequest,
  DecisionRecord,
  DecisionRecommendation,
  DecisionStatus,
} from "./decision-types";

import {
  PersistentDecisionLedger,
} from "./persistent-decision-ledger";

import type {
  DecisionAuthorizationRouter,
  CreateAuthorizationRouteRequest,
} from "./authorization-router";

import type {
  AuthorityVerificationService,
  AuthorityVerificationRequest,
} from "./authority-verification";

export interface WorkflowResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface EvidenceReviewRequest {
  decisionId: string;
  evidence: DecisionEvidence[];
  reviewerId: string;
  reviewNotes: string;
}

export interface RecommendationRequest {
  decisionId: string;
  recommendation: DecisionRecommendation;
  generatedBy: string;
}

export interface AuthorizationRequest {
  decisionId: string;
  reviewers: CreateAuthorizationRouteRequest["reviewers"];
  requiredApprovals: number;
  verification: AuthorityVerificationRequest;
}

export interface AuthorizationCompletionRequest {
  decisionId: string;
  routeId: string;
  reviewerId: string;
  decision: "approved" | "rejected" | "returned";
  comments: string;
  authorizationReference?: string;
  verification: AuthorityVerificationRequest;
}

export interface DecisionWorkflowDependencies {
  ledger: PersistentDecisionLedger;
  router: DecisionAuthorizationRouter;
  authorityVerification: AuthorityVerificationService;
  createDecisionId?: () => string;
  clock?: () => Date;
}

const TERMINAL_STATUSES: readonly DecisionStatus[] = [
  "closed",
];

function nonEmpty(value: string): boolean {
  return value.trim().length > 0;
}

export class ExecutiveDecisionWorkflow {
  private readonly ledger: PersistentDecisionLedger;
  private readonly router: DecisionAuthorizationRouter;
  private readonly authorityVerification: AuthorityVerificationService;
  private readonly createDecisionId: () => string;
  private readonly clock: () => Date;

  constructor(dependencies: DecisionWorkflowDependencies) {
    this.ledger = dependencies.ledger;
    this.router = dependencies.router;
    this.authorityVerification = dependencies.authorityVerification;
    this.createDecisionId =
      dependencies.createDecisionId ??
      (() => crypto.randomUUID());
    this.clock = dependencies.clock ?? (() => new Date());
  }

  /**
   * Accepts a new decision request.
   * Intake does not imply approval or authorization.
   */
  async submit(
    request: DecisionIntakeRequest,
  ): Promise<WorkflowResult<DecisionRecord>> {
    if (
      !nonEmpty(request.title) ||
      !nonEmpty(request.description) ||
      !nonEmpty(request.requestedBy)
    ) {
      return {
        success: false,
        error: "Decision title, description, and requester are required.",
      };
    }

    const now = this.clock().toISOString();

    const record: DecisionRecord = {
      id: this.createDecisionId(),
      title: request.title.trim(),
      description: request.description.trim(),
      category: request.category,
      priority: "medium",
      status: "received",
      requestedBy: request.requestedBy,
      requestedAt: now,
      evidence: request.evidence ?? [],
      risks: [],
      authorization: {
        status: "not_required",
      },
      dueAt: request.dueAt,
      createdAt: now,
      updatedAt: now,
    };

    const result = await this.ledger.create(
      record,
      request.requestedBy,
    );

    if (!result.success || !result.data) {
      return {
        success: false,
        error: result.error ?? "Decision intake failed.",
      };
    }

    return {
      success: true,
      data: result.data,
    };
  }

  /**
   * Moves an existing decision into review.
   */
  async beginReview(
    decisionId: string,
    actorId: string,
  ): Promise<WorkflowResult<DecisionRecord>> {
    const current = await this.ledger.getById(decisionId);

    if (!current.success || !current.data) {
      return {
        success: false,
        error: current.error ?? "Decision not found.",
      };
    }

    if (current.data.status !== "received") {
      return {
        success: false,
        error: "Only received decisions can enter initial review.",
      };
    }

    return this.updateStatus(
      current.data,
      "under_review",
      actorId,
      "Decision review initiated.",
    );
  }

  /**
   * Records evidence submitted for review.
   * This method does not independently prove the authenticity
   * of evidence sources.
   */
  async reviewEvidence(
    request: EvidenceReviewRequest,
  ): Promise<WorkflowResult<DecisionRecord>> {
    if (
      !nonEmpty(request.reviewerId) ||
      !nonEmpty(request.reviewNotes)
    ) {
      return {
        success: false,
        error: "Reviewer identity and review notes are required.",
      };
    }

    const current = await this.ledger.getById(request.decisionId);

    if (!current.success || !current.data) {
      return {
        success: false,
        error: current.error ?? "Decision not found.",
      };
    }

    if (
      current.data.status !== "under_review" &&
      current.data.status !== "evidence_required"
    ) {
      return {
        success: false,
        error: "Decision is not in an evidence review state.",
      };
    }

    const existingIds = new Set(
      current.data.evidence.map((item) => item.id),
    );

    const duplicate = request.evidence.some(
      (item) => existingIds.has(item.id),
    );

    if (duplicate) {
      return {
        success: false,
        error: "Evidence contains an identifier already on this decision.",
      };
    }

    const updatedEvidence = [
      ...current.data.evidence,
      ...request.evidence,
    ];

    const result = await this.ledger.update({
      decisionId: current.data.id,
      expectedUpdatedAt: current.data.updatedAt,
      actorId: request.reviewerId,
      reason: `Evidence review: ${request.reviewNotes}`,
      changes: {
        evidence: updatedEvidence,
        status: "under_review",
      },
    });

    return result;
  }

  /**
   * Saves a recommendation for human review.
   * A recommendation never constitutes authorization.
   */
  async submitRecommendation(
    request: RecommendationRequest,
  ): Promise<WorkflowResult<DecisionRecord>> {
    if (!nonEmpty(request.generatedBy)) {
      return {
        success: false,
        error: "Recommendation source is required.",
      };
    }

    const current = await this.ledger.getById(request.decisionId);

    if (!current.success || !current.data) {
      return {
        success: false,
        error: current.error ?? "Decision not found.",
      };
    }

    if (current.data.status !== "under_review") {
      return {
        success: false,
        error: "Recommendations require an active review state.",
      };
    }

    if (!request.recommendation.requiresHumanReview) {
      return {
        success: false,
        error: "Recommendations must require human review.",
      };
    }

    const result = await this.ledger.update({
      decisionId: current.data.id,
      expectedUpdatedAt: current.data.updatedAt,
      actorId: request.generatedBy,
      reason: "Recommendation submitted for human review.",
      changes: {
        recommendation: request.recommendation,
        status: "recommendation_ready",
      },
    });

    return result;
  }

  /**
   * Creates an authorization route only after independent
   * authority verification succeeds.
   */
  async requestAuthorization(
    request: AuthorizationRequest,
  ): Promise<WorkflowResult<DecisionRecord>> {
    const current = await this.ledger.getById(request.decisionId);

    if (!current.success || !current.data) {
      return {
        success: false,
        error: current.error ?? "Decision not found.",
      };
    }

    if (current.data.status !== "recommendation_ready") {
      return {
        success: false,
        error: "Decision must have a completed recommendation.",
      };
    }

    if (!current.data.recommendation) {
      return {
        success: false,
        error: "A recommendation is required.",
      };
    }

    const verification =
      await this.authorityVerification.verify(
        request.verification,
      );

    if (!verification.authorized) {
      return {
        success: false,
        error: "Authorization authority verification failed.",
      };
    }

    if (
      !Number.isInteger(request.requiredApprovals) ||
      request.requiredApprovals < 1 ||
      request.requiredApprovals > request.reviewers.length
    ) {
      return {
        success: false,
        error: "Required approval count is invalid.",
      };
    }

    const route = await this.router.createRoute({
      decisionId: request.decisionId,
      reviewers: request.reviewers,
      requiredApprovals: request.requiredApprovals,
    });

    if (!route.success || !route.data) {
      return {
        success: false,
        error: route.error ?? "Authorization route creation failed.",
      };
    }

    const updated = await this.ledger.update({
      decisionId: current.data.id,
      expectedUpdatedAt: current.data.updatedAt,
      actorId: verification.principalId,
      reason: "Authorization review route created.",
      changes: {
        status: "awaiting_authorization",
        authorization: {
          status: "pending",
          assignedReviewerId: request.reviewers
            .map((reviewer) => reviewer.reviewerId)
            .join(","),
        },
      },
    });

    if (!updated.success || !updated.data) {
      await this.router.cancelRoute(route.data.id);

      return {
        success: false,
        error: updated.error ?? "Could not update decision status.",
      };
    }

    return updated;
  }

  /**
   * Records a human authorization decision only after verifying
   * the reviewer's identity and delegated authority.
   */
  async completeAuthorization(
    request: AuthorizationCompletionRequest,
  ): Promise<WorkflowResult<DecisionRecord>> {
    const current = await this.ledger.getById(request.decisionId);

    if (!current.success || !current.data) {
      return {
        success: false,
        error: current.error ?? "Decision not found.",
      };
    }

    if (current.data.status !== "awaiting_authorization") {
      return {
        success: false,
        error: "Decision is not awaiting authorization.",
      };
    }

    const verification =
      await this.authorityVerification.verify(
        request.verification,
      );

    if (!verification.authorized) {
      return {
        success: false,
        error: "Reviewer authority could not be verified.",
      };
    }

    if (
      verification.principalId !== request.reviewerId
    ) {
      return {
        success: false,
        error: "Verified identity does not match the assigned reviewer.",
      };
    }

    const review = await this.router.recordReview({
      routeId: request.routeId,
      reviewerId: request.reviewerId,
      decision: request.decision,
      comments: request.comments,
      authorizationReference: request.authorizationReference,
    });

    if (!review.success || !review.data) {
      return {
        success: false,
        error: review.error ?? "Authorization review failed.",
      };
    }

    const routeStatus = review.data.status;

    let nextStatus: DecisionStatus;

    if (routeStatus === "approved") {
      nextStatus = "approved";
    } else if (routeStatus === "rejected") {
      nextStatus = "rejected";
    } else if (
      routeStatus === "returned" ||
      routeStatus === "cancelled"
    ) {
      nextStatus = "returned";
    } else {
      return {
        success: false,
        error: "Authorization route is still awaiting required reviews.",
      };
    }

    const authorizationStatus =
      nextStatus === "approved"
        ? "approved"
        : nextStatus === "rejected"
          ? "rejected"
          : "pending";

    return this.updateStatus(
      current.data,
      nextStatus,
      request.reviewerId,
      "Human authorization review completed.",
      {
        status: authorizationStatus,
        assignedReviewerId: request.reviewerId,
        reviewerIdentity: verification.principalId,
        authorizationReference:
          request.authorizationReference,
        approvedAt:
          nextStatus === "approved"
            ? this.clock().toISOString()
            : undefined,
      },
    );
  }

  /**
   * Closes a decision record.
   * Closing does not execute the decision.
   */
  async close(
    decisionId: string,
    actorId: string,
    reason: string,
  ): Promise<WorkflowResult<DecisionRecord>> {
    if (!nonEmpty(reason)) {
      return {
        success: false,
        error: "A closure reason is required.",
      };
    }

    const current = await this.ledger.getById(decisionId);

    if (!current.success || !current.data) {
      return {
        success: false,
        error: current.error ?? "Decision not found.",
      };
    }

    if (TERMINAL_STATUSES.includes(current.data.status)) {
      return {
        success: false,
        error: "Decision is already closed.",
      };
    }

    return this.updateStatus(
      current.data,
      "closed",
      actorId,
      reason,
    );
  }

  private async updateStatus(
    current: DecisionRecord,
    status: DecisionStatus,
    actorId: string,
    reason: string,
    authorization = current.authorization,
  ): Promise<WorkflowResult<DecisionRecord>> {
    return this.ledger.update({
      decisionId: current.id,
      expectedUpdatedAt: current.updatedAt,
      actorId,
      reason,
      changes: {
        status,
        authorization,
      },
    });
  }
}
