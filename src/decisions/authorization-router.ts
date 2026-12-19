
import {
  type DecisionCategory,
  type DecisionPriority,
} from "./decision-types";

import {
  type DelegatedAuthority,
  type ExecutiveRole,
  type AuthorizationPolicyResult,
  DecisionAuthorizationPolicy,
} from "./authorization-policy";

export type ReviewerDecision =
  | "approved"
  | "rejected"
  | "returned";

export interface AuthorizationReviewer {
  officerId: string;
  role: ExecutiveRole;
  authority: DelegatedAuthority;
}

export interface AuthorizationRouteRequest {
  decisionId: string;
  category: DecisionCategory;
  priority: DecisionPriority;
  requestedBy: string;
  reviewers: AuthorizationReviewer[];
  requiredApprovals?: number;
  financialAmount?: number;
  currency?: string;
  requiresIndependentReview?: boolean;
}

export interface AuthorizationReview {
  reviewerId: string;
  reviewerRole: ExecutiveRole;
  decision: ReviewerDecision;
  reviewedAt: string;
  comments?: string;
  authorizationReference: string;
}

export interface AuthorizationRoute {
  decisionId: string;
  status:
    | "awaiting_review"
    | "approved"
    | "rejected"
    | "returned"
    | "review_blocked";
  requiredApprovals: number;
  reviews: AuthorizationReview[];
  assignedReviewerIds: string[];
  outstandingReviewerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface AuthorizationRouteResult {
  success: boolean;
  route?: AuthorizationRoute;
  policyResults: AuthorizationPolicyResult[];
  errors: string[];
}

export interface AuthorizationRouterOptions {
  clock?: () => Date;
  policy?: DecisionAuthorizationPolicy;
}

export class DecisionAuthorizationRouter {
  private readonly clock: () => Date;
  private readonly policy: DecisionAuthorizationPolicy;
  private readonly routes = new Map<
    string,
    AuthorizationRoute
  >();

  public constructor(
    options: AuthorizationRouterOptions = {},
  ) {
    this.clock = options.clock ?? (() => new Date());
    this.policy =
      options.policy ??
      new DecisionAuthorizationPolicy({
        clock: this.clock,
      });
  }

  public createRoute(
    request: AuthorizationRouteRequest,
  ): AuthorizationRouteResult {
    const errors: string[] = [];
    const policyResults: AuthorizationPolicyResult[] = [];

    if (!request.decisionId.trim()) {
      errors.push("Decision ID is required.");
    }

    if (!request.requestedBy.trim()) {
      errors.push("Requesting officer ID is required.");
    }

    if (this.routes.has(request.decisionId)) {
      errors.push(
        "An authorization route already exists for this decision.",
      );
    }

    if (
      !Array.isArray(request.reviewers) ||
      request.reviewers.length === 0
    ) {
      errors.push(
        "At least one human reviewer must be assigned.",
      );
    }

    const reviewerIds = new Set<string>();

    for (const reviewer of request.reviewers) {
      if (
        !reviewer ||
        typeof reviewer.officerId !== "string" ||
        !reviewer.officerId.trim()
      ) {
        errors.push("A reviewer has an invalid officer ID.");
        continue;
      }

      if (reviewerIds.has(reviewer.officerId)) {
        errors.push(
          `Reviewer ${reviewer.officerId} appears more than once.`,
        );
      }

      reviewerIds.add(reviewer.officerId);

      if (reviewer.officerId === request.requestedBy) {
        errors.push(
          "The requester cannot be assigned as their own reviewer.",
        );
      }

      const policyResult = this.policy.evaluate({
        decisionId: request.decisionId,
        category: request.category,
        priority: request.priority,
        requestedBy: request.requestedBy,
        reviewerId: reviewer.officerId,
        reviewerRole: reviewer.role,
        authority: reviewer.authority,
        financialAmount: request.financialAmount,
        currency: request.currency,
        requiresIndependentReview:
          request.requiresIndependentReview,
      });

      policyResults.push(policyResult);

      if (!policyResult.permitted) {
        errors.push(
          `Reviewer ${reviewer.officerId} failed authorization policy evaluation.`,
        );
      }
    }

    const policyApprovalCount =
      policyResults.length > 0
        ? Math.max(
            ...policyResults.map(
              (result) => result.requiredApprovals,
            ),
          )
        : 1;

    const requiredApprovals =
      request.requiredApprovals ?? policyApprovalCount;

    if (
      !Number.isInteger(requiredApprovals) ||
      requiredApprovals < 1
    ) {
      errors.push(
        "Required approval count must be a positive integer.",
      );
    }

    if (
      requiredApprovals > reviewerIds.size
    ) {
      errors.push(
        "Assigned eligible reviewers are fewer than required approvals.",
      );
    }

    if (errors.length > 0) {
      return {
        success: false,
        policyResults,
        errors,
      };
    }

    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      return {
        success: false,
        policyResults,
        errors: [
          "The configured clock returned an invalid date.",
        ],
      };
    }

    const timestamp = now.toISOString();

    const route: AuthorizationRoute = {
      decisionId: request.decisionId,
      status: "awaiting_review",
      requiredApprovals,
      reviews: [],
      assignedReviewerIds: [...reviewerIds],
      outstandingReviewerIds: [...reviewerIds],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    this.routes.set(request.decisionId, route);

    return {
      success: true,
      route: this.copyRoute(route),
      policyResults,
      errors: [],
    };
  }

  public recordReview(
    decisionId: string,
    reviewerId: string,
    decision: ReviewerDecision,
    authorizationReference: string,
    comments?: string,
  ): AuthorizationRouteResult {
    const route = this.routes.get(decisionId);

    if (!route) {
      return this.failure(
        "Authorization route was not found.",
      );
    }

    if (route.status !== "awaiting_review") {
      return this.failure(
        "This authorization route is no longer accepting reviews.",
        route,
      );
    }

    if (
      !route.assignedReviewerIds.includes(reviewerId)
    ) {
      return this.failure(
        "Reviewer is not assigned to this authorization route.",
        route,
      );
    }

    if (
      route.reviews.some(
        (review) => review.reviewerId === reviewerId,
      )
    ) {
      return this.failure(
        "This reviewer has already submitted a review.",
        route,
      );
    }

    if (
      !["approved", "rejected", "returned"].includes(
        decision,
      )
    ) {
      return this.failure(
        "Reviewer decision is invalid.",
        route,
      );
    }

    if (!authorizationReference.trim()) {
      return this.failure(
        "An authorization reference is required.",
        route,
      );
    }

    if (
      comments !== undefined &&
      typeof comments !== "string"
    ) {
      return this.failure(
        "Review comments must be a string.",
        route,
      );
    }

    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      return this.failure(
        "The configured clock returned an invalid date.",
        route,
      );
    }

    const reviewerRole = this.findReviewerRole(
      decisionId,
      reviewerId,
    );

    if (!reviewerRole) {
      return this.failure(
        "Reviewer role could not be established.",
        route,
      );
    }

    const review: AuthorizationReview = {
      reviewerId,
      reviewerRole,
      decision,
      reviewedAt: now.toISOString(),
      authorizationReference,
      ...(comments ? { comments } : {}),
    };

    const updatedReviews = [
      ...route.reviews,
      review,
    ];

    const approvedCount = updatedReviews.filter(
      (item) => item.decision === "approved",
    ).length;

    const rejected = updatedReviews.some(
      (item) => item.decision === "rejected",
    );

    const returned = updatedReviews.some(
      (item) => item.decision === "returned",
    );

    let status: AuthorizationRoute["status"] =
      "awaiting_review";

    if (rejected) {
      status = "rejected";
    } else if (returned) {
      status = "returned";
    } else if (
      approvedCount >= route.requiredApprovals
    ) {
      status = "approved";
    }

    const updatedRoute: AuthorizationRoute = {
      ...route,
      status,
      reviews: updatedReviews,
      outstandingReviewerIds:
        route.assignedReviewerIds.filter(
          (id) =>
            !updatedReviews.some(
              (reviewItem) =>
                reviewItem.reviewerId === id,
            ),
        ),
      updatedAt: now.toISOString(),
    };

    this.routes.set(decisionId, updatedRoute);

    return {
      success: true,
      route: this.copyRoute(updatedRoute),
      policyResults: [],
      errors: [],
    };
  }

  public getRoute(
    decisionId: string,
  ): AuthorizationRoute | undefined {
    const route = this.routes.get(decisionId);

    return route ? this.copyRoute(route) : undefined;
  }

  private findReviewerRole(
    decisionId: string,
    reviewerId: string,
  ): ExecutiveRole | undefined {
    const route = this.routes.get(decisionId);

    if (!route) {
      return undefined;
    }

    const assignedIndex =
      route.assignedReviewerIds.indexOf(reviewerId);

    if (assignedIndex < 0) {
      return undefined;
    }

    const previousReview = route.reviews.find(
      (review) => review.reviewerId === reviewerId,
    );

    return previousReview?.reviewerRole;
  }

  private copyRoute(
    route: AuthorizationRoute,
  ): AuthorizationRoute {
    return {
      ...route,
      reviews: route.reviews.map(
        (review) => ({ ...review }),
      ),
      assignedReviewerIds: [
        ...route.assignedReviewerIds,
      ],
      outstandingReviewerIds: [
        ...route.outstandingReviewerIds,
      ],
    };
  }

  private failure(
    message: string,
    route?: AuthorizationRoute,
  ): AuthorizationRouteResult {
    return {
      success: false,
      ...(route ? { route: this.copyRoute(route) } : {}),
      policyResults: [],
      errors: [message],
    };
  }
}

export function createDecisionAuthorizationRouter(
  options: AuthorizationRouterOptions = {},
): DecisionAuthorizationRouter {
  return new DecisionAuthorizationRouter(options);
}
