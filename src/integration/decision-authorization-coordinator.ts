
/**
 * BEAST 3.0
 * Executive Vice President Engine
 *
 * Phase 8 — Decision Authorization Coordinator
 *
 * Coordinates:
 * - Decision retrieval
 * - Persistent authorization routing
 * - Independent authority verification
 * - Human review submission
 * - Decision and audit persistence
 *
 * This component does not grant organizational authority.
 */

import type {
  DecisionRecord,
  DecisionAuditEvent,
} from "../decisions/decision-types";

import type {
  AuthorizationRouteRecord,
  AuthorizationReviewDecision,
} from "../decisions/authorization-repository";

import {
  PersistentAuthorizationRouter,
} from "../decisions/persistent-authorization-router";

export interface AuthorizationVerificationRequest {
  principalId: string;
  decisionId: string;
  routeId: string;
  requestedAction: AuthorizationReviewDecision;
  authorizationReference?: string;
}

export interface AuthorizationVerificationResult {
  authorized: boolean;
  principalId: string;
  status: string;
  reason: string;
}

export interface DecisionAuthorizationAuditInput {
  decisionId: string;
  actorId: string;
  eventType: string;
  details: Record<string, string | number | boolean>;
}

export interface DecisionAuthorizationCoordinatorDependencies {
  loadDecision(
    decisionId: string
  ): Promise<DecisionRecord | null>;

  verifyAuthority(
    request: AuthorizationVerificationRequest
  ): Promise<AuthorizationVerificationResult>;

  persistDecisionAndAudit(
    decision: DecisionRecord,
    event: DecisionAuditEvent
  ): Promise<void>;

  createAuditEvent(
    input: DecisionAuthorizationAuditInput
  ): DecisionAuditEvent;
}

export interface SubmitHumanReviewRequest {
  routeId: string;
  decisionId: string;
  principalId: string;
  reviewDecision: AuthorizationReviewDecision;
  comments: string;
  authorizationReference?: string;
}

export interface DecisionAuthorizationResult {
  success: boolean;
  decision?: DecisionRecord;
  route?: AuthorizationRouteRecord;
  error?: string;
  code?: string;
}

export class DecisionAuthorizationCoordinator {
  constructor(
    private readonly router: PersistentAuthorizationRouter,
    private readonly dependencies:
      DecisionAuthorizationCoordinatorDependencies
  ) {}

  async submitHumanReview(
    request: SubmitHumanReviewRequest
  ): Promise<DecisionAuthorizationResult> {
    try {
      if (
        !request.routeId.trim() ||
        !request.decisionId.trim() ||
        !request.principalId.trim()
      ) {
        return this.failure(
          "Route, decision, and authenticated principal are required.",
          "INVALID_INPUT"
        );
      }

      const decision =
        await this.dependencies.loadDecision(
          request.decisionId
        );

      if (!decision) {
        return this.failure(
          "Decision record was not found.",
          "DECISION_NOT_FOUND"
        );
      }

      if (
        decision.status !== "awaiting_authorization"
      ) {
        return this.failure(
          "Decision is not awaiting authorization.",
          "INVALID_DECISION_STATUS"
        );
      }

      const routeResult =
        await this.router.getRoute(request.routeId);

      if (
        !routeResult.success ||
        !routeResult.data
      ) {
        return this.failure(
          routeResult.error ??
            "Authorization route could not be retrieved.",
          routeResult.code ?? "ROUTE_NOT_FOUND"
        );
      }

      const route = routeResult.data;

      if (route.decisionId !== decision.id) {
        return this.failure(
          "Authorization route does not belong to this decision.",
          "DECISION_ROUTE_MISMATCH"
        );
      }

      if (route.status !== "pending") {
        return this.failure(
          "Authorization route is not accepting reviews.",
          "ROUTE_NOT_PENDING"
        );
      }

      const assignedReviewer = route.reviewers.find(
        (reviewer) =>
          reviewer.reviewerId === request.principalId
      );

      if (!assignedReviewer) {
        return this.failure(
          "Authenticated principal is not assigned to this route.",
          "REVIEWER_NOT_ASSIGNED"
        );
      }

      const verification =
        await this.dependencies.verifyAuthority({
          principalId: request.principalId,
          decisionId: request.decisionId,
          routeId: request.routeId,
          requestedAction: request.reviewDecision,
          authorizationReference:
            request.authorizationReference,
        });

      if (
        !verification.authorized ||
        verification.principalId !== request.principalId
      ) {
        return this.failure(
          verification.reason ||
            "Independent authority verification failed.",
          "AUTHORITY_NOT_VERIFIED"
        );
      }

      const reviewResult =
        await this.router.recordReview({
          routeId: request.routeId,
          reviewerId: request.principalId,
          decision: request.reviewDecision,
          comments: request.comments,
          authorizationReference:
            request.authorizationReference,
        });

      if (
        !reviewResult.success ||
        !reviewResult.data
      ) {
        return this.failure(
          reviewResult.error ??
            "Review could not be recorded.",
          reviewResult.code ?? "REVIEW_FAILED"
        );
      }

      const updatedRoute = reviewResult.data;

      const updatedDecision: DecisionRecord = {
        ...decision,
        authorization: {
          ...decision.authorization,
          status:
            updatedRoute.status === "approved"
              ? "approved"
              : updatedRoute.status === "rejected"
                ? "rejected"
                : updatedRoute.status === "returned"
                  ? "pending"
                  : decision.authorization.status,
          assignedReviewerId:
            updatedRoute.reviewers
              .map((reviewer) => reviewer.reviewerId)
              .join(","),
          reviewerIdentity: request.principalId,
          authorizationReference:
            request.authorizationReference,
          ...(request.reviewDecision === "approved"
            ? { approvedAt: new Date().toISOString() }
            : {}),
        },
        status:
          updatedRoute.status === "approved"
            ? "approved"
            : updatedRoute.status === "rejected"
              ? "rejected"
              : updatedRoute.status === "returned"
                ? "returned"
                : decision.status,
        updatedAt: new Date().toISOString(),
      };

      const auditEvent =
        this.dependencies.createAuditEvent({
          decisionId: decision.id,
          actorId: request.principalId,
          eventType: "authorization_review_recorded",
          details: {
            routeId: updatedRoute.id,
            reviewDecision: request.reviewDecision,
            routeStatus: updatedRoute.status,
            authorityVerified: true,
          },
        });

      await this.dependencies.persistDecisionAndAudit(
        updatedDecision,
        auditEvent
      );

      return {
        success: true,
        decision: updatedDecision,
        route: updatedRoute,
      };
    } catch (error) {
      return this.failure(
        error instanceof Error
          ? error.message
          : "Unexpected authorization coordination failure.",
        "COORDINATION_FAILURE"
      );
    }
  }

  private failure(
    error: string,
    code: string
  ): DecisionAuthorizationResult {
    return {
      success: false,
      error,
      code,
    };
  }
}
