
/**
 * BEAST 3.0
 * Executive Vice President Engine
 *
 * Phase 8 — Persistent Authorization Router
 *
 * Connects authorization routing to durable storage.
 *
 * IMPORTANT:
 * This router checks reviewer assignment and workflow
 * conditions. It does not independently authenticate
 * a reviewer or establish delegated authority.
 *
 * Authority verification must occur before a review
 * is accepted by the application workflow.
 */

import { randomUUID } from "node:crypto";

import {
  AuthorizationRepositoryError,
  type AuthorizationRepository,
  type AuthorizationRouteRecord,
  type AuthorizationReviewer,
  type AuthorizationReview,
  type AuthorizationReviewDecision,
  type AuthorizationRouteStatus,
} from "./authorization-repository";

export interface CreatePersistentAuthorizationRouteRequest {
  decisionId: string;
  reviewers: AuthorizationReviewer[];
  requiredApprovals: number;
}

export interface RecordPersistentAuthorizationReviewRequest {
  routeId: string;
  reviewerId: string;
  decision: AuthorizationReviewDecision;
  comments: string;
  authorizationReference?: string;
}

export interface PersistentAuthorizationRouterResult<T> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
}

export interface PersistentAuthorizationRouterOptions {
  now?: () => Date;
  generateId?: () => string;
}

export class PersistentAuthorizationRouter {
  private readonly now: () => Date;
  private readonly generateId: () => string;

  constructor(
    private readonly repository: AuthorizationRepository,
    options: PersistentAuthorizationRouterOptions = {}
  ) {
    this.now = options.now ?? (() => new Date());
    this.generateId = options.generateId ?? randomUUID;
  }

  async createRoute(
    request: CreatePersistentAuthorizationRouteRequest
  ): Promise<
    PersistentAuthorizationRouterResult<AuthorizationRouteRecord>
  > {
    try {
      const reviewers = request.reviewers.map(
        (reviewer) => ({
          reviewerId: reviewer.reviewerId.trim(),
          role: reviewer.role.trim(),
        })
      );

      if (!request.decisionId.trim()) {
        return this.failure(
          "Decision ID is required.",
          "INVALID_INPUT"
        );
      }

      if (
        reviewers.length === 0 ||
        reviewers.some(
          (reviewer) =>
            !reviewer.reviewerId || !reviewer.role
        )
      ) {
        return this.failure(
          "Valid reviewer assignments are required.",
          "INVALID_REVIEWERS"
        );
      }

      const reviewerIds = reviewers.map(
        (reviewer) => reviewer.reviewerId
      );

      if (
        new Set(reviewerIds).size !== reviewerIds.length
      ) {
        return this.failure(
          "Duplicate reviewer assignments are not allowed.",
          "DUPLICATE_REVIEWER"
        );
      }

      if (
        !Number.isInteger(request.requiredApprovals) ||
        request.requiredApprovals < 1 ||
        request.requiredApprovals > reviewers.length
      ) {
        return this.failure(
          "Required approvals must be between one and the number of assigned reviewers.",
          "INVALID_APPROVAL_THRESHOLD"
        );
      }

      const timestamp = this.now().toISOString();

      const route: AuthorizationRouteRecord = {
        id: this.generateId(),
        decisionId: request.decisionId.trim(),
        reviewers,
        reviews: [],
        status: "pending",
        requiredApprovals: request.requiredApprovals,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      const created = await this.repository.create(route);

      return {
        success: true,
        data: created,
      };
    } catch (error) {
      return this.handleError(error);
    }
  }

  async recordReview(
    request: RecordPersistentAuthorizationReviewRequest
  ): Promise<
    PersistentAuthorizationRouterResult<AuthorizationRouteRecord>
  > {
    try {
      const route = await this.repository.findById(
        request.routeId
      );

      if (!route) {
        return this.failure(
          "Authorization route was not found.",
          "NOT_FOUND"
        );
      }

      if (route.status !== "pending") {
        return this.failure(
          "This authorization route is not accepting reviews.",
          "ROUTE_NOT_PENDING"
        );
      }

      const reviewer = route.reviewers.find(
        (item) => item.reviewerId === request.reviewerId
      );

      if (!reviewer) {
        return this.failure(
          "Reviewer is not assigned to this authorization route.",
          "REVIEWER_NOT_ASSIGNED"
        );
      }

      const alreadyReviewed = route.reviews.some(
        (review) =>
          review.reviewerId === request.reviewerId
      );

      if (alreadyReviewed) {
        return this.failure(
          "This reviewer has already submitted a review.",
          "DUPLICATE_REVIEW"
        );
      }

      if (!request.reviewerId.trim()) {
        return this.failure(
          "Reviewer ID is required.",
          "INVALID_REVIEWER"
        );
      }

      if (
        !["approved", "rejected", "returned"].includes(
          request.decision
        )
      ) {
        return this.failure(
          "Unsupported review decision.",
          "INVALID_DECISION"
        );
      }

      const review: AuthorizationReview = {
        reviewerId: reviewer.reviewerId,
        reviewerRole: reviewer.role,
        decision: request.decision,
        comments: request.comments.trim(),
        reviewedAt: this.now().toISOString(),
        ...(request.authorizationReference
          ? {
              authorizationReference:
                request.authorizationReference.trim(),
            }
          : {}),
      };

      const updatedReviews = [
        ...route.reviews,
        review,
      ];

      let updatedStatus: AuthorizationRouteStatus = "pending";

      if (request.decision === "rejected") {
        updatedStatus = "rejected";
      } else if (request.decision === "returned") {
        updatedStatus = "returned";
      } else {
        const approvalCount = updatedReviews.filter(
          (item) => item.decision === "approved"
        ).length;

        if (approvalCount >= route.requiredApprovals) {
          updatedStatus = "approved";
        }
      }

      const updatedRoute: AuthorizationRouteRecord = {
        ...route,
        reviews: updatedReviews,
        status: updatedStatus,
        updatedAt: this.now().toISOString(),
      };

      const saved = await this.repository.update(
        updatedRoute,
        route.updatedAt
      );

      return {
        success: true,
        data: saved,
      };
    } catch (error) {
      return this.handleError(error);
    }
  }

  async getRoute(
    routeId: string
  ): Promise<
    PersistentAuthorizationRouterResult<AuthorizationRouteRecord>
  > {
    try {
      const route = await this.repository.findById(routeId);

      if (!route) {
        return this.failure(
          "Authorization route was not found.",
          "NOT_FOUND"
        );
      }

      return {
        success: true,
        data: route,
      };
    } catch (error) {
      return this.handleError(error);
    }
  }

  async getRoutesForDecision(
    decisionId: string
  ): Promise<
    PersistentAuthorizationRouterResult<AuthorizationRouteRecord[]>
  > {
    try {
      if (!decisionId.trim()) {
        return this.failure(
          "Decision ID is required.",
          "INVALID_INPUT"
        );
      }

      const result = await this.repository.list({
        decisionId,
        limit: 500,
        offset: 0,
      });

      return {
        success: true,
        data: result.routes,
      };
    } catch (error) {
      return this.handleError(error);
    }
  }

  async cancelRoute(
    routeId: string
  ): Promise<
    PersistentAuthorizationRouterResult<AuthorizationRouteRecord>
  > {
    try {
      const route = await this.repository.findById(routeId);

      if (!route) {
        return this.failure(
          "Authorization route was not found.",
          "NOT_FOUND"
        );
      }

      if (route.status !== "pending") {
        return this.failure(
          "Only pending authorization routes can be cancelled.",
          "ROUTE_NOT_PENDING"
        );
      }

      const cancelled: AuthorizationRouteRecord = {
        ...route,
        status: "cancelled",
        updatedAt: this.now().toISOString(),
      };

      const saved = await this.repository.update(
        cancelled,
        route.updatedAt
      );

      return {
        success: true,
        data: saved,
      };
    } catch (error) {
      return this.handleError(error);
    }
  }

  private failure<T>(
    error: string,
    code: string
  ): PersistentAuthorizationRouterResult<T> {
    return {
      success: false,
      error,
      code,
    };
  }

  private handleError<T>(
    error: unknown
  ): PersistentAuthorizationRouterResult<T> {
    if (error instanceof AuthorizationRepositoryError) {
      return this.failure(
        error.message,
        error.code
      );
    }

    return this.failure(
      error instanceof Error
        ? error.message
        : "An unexpected authorization error occurred.",
      "INTERNAL_ERROR"
    );
  }
}
