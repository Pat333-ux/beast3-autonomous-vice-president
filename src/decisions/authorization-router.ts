
export type AuthorizationRouteStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "returned"
  | "cancelled";

export type AuthorizationReviewDecision =
  | "approved"
  | "rejected"
  | "returned";

export interface AuthorizationReviewer {
  reviewerId: string;
  role: string;
}

export interface AuthorizationReview {
  reviewerId: string;
  reviewerRole: string;
  decision: AuthorizationReviewDecision;
  comments: string;
  reviewedAt: string;
  authorizationReference?: string;
}

export interface AuthorizationRoute {
  id: string;
  decisionId: string;
  reviewers: AuthorizationReviewer[];
  reviews: AuthorizationReview[];
  status: AuthorizationRouteStatus;
  requiredApprovals: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAuthorizationRouteRequest {
  decisionId: string;
  reviewers: AuthorizationReviewer[];
  requiredApprovals: number;
}

export interface RecordAuthorizationReviewRequest {
  routeId: string;
  reviewerId: string;
  decision: AuthorizationReviewDecision;
  comments: string;
  authorizationReference?: string;
}

export interface AuthorizationRouterResult<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface AuthorizationRouterOptions {
  clock?: () => Date;
  createId?: () => string;
}

export class DecisionAuthorizationRouter {
  private readonly routes = new Map<string, AuthorizationRoute>();

  private readonly clock: () => Date;

  private readonly createId: () => string;

  constructor(options: AuthorizationRouterOptions = {}) {
    this.clock = options.clock ?? (() => new Date());

    this.createId =
      options.createId ??
      (() => {
        if (
          typeof globalThis.crypto === "undefined" ||
          typeof globalThis.crypto.randomUUID !== "function"
        ) {
          throw new Error(
            "Secure UUID generation is unavailable."
          );
        }

        return globalThis.crypto.randomUUID();
      });
  }

  createRoute(
    request: CreateAuthorizationRouteRequest
  ): AuthorizationRouterResult<AuthorizationRoute> {
    if (!request.decisionId.trim()) {
      return {
        success: false,
        error: "Decision ID is required.",
      };
    }

    if (
      !Number.isInteger(request.requiredApprovals) ||
      request.requiredApprovals < 1
    ) {
      return {
        success: false,
        error: "At least one approval is required.",
      };
    }

    if (request.reviewers.length === 0) {
      return {
        success: false,
        error: "At least one reviewer must be assigned.",
      };
    }

    if (request.requiredApprovals > request.reviewers.length) {
      return {
        success: false,
        error:
          "Required approvals cannot exceed assigned reviewers.",
      };
    }

    const reviewerIds = request.reviewers.map(
      (reviewer) => reviewer.reviewerId
    );

    if (new Set(reviewerIds).size !== reviewerIds.length) {
      return {
        success: false,
        error: "Duplicate reviewer assignments are not allowed.",
      };
    }

    for (const reviewer of request.reviewers) {
      if (
        !reviewer.reviewerId.trim() ||
        !reviewer.role.trim()
      ) {
        return {
          success: false,
          error: "Every reviewer needs an ID and role.",
        };
      }
    }

    const now = this.clock().toISOString();

    const route: AuthorizationRoute = {
      id: this.createId(),
      decisionId: request.decisionId,
      reviewers: request.reviewers.map((reviewer) => ({
        ...reviewer,
      })),
      reviews: [],
      status: "pending",
      requiredApprovals: request.requiredApprovals,
      createdAt: now,
      updatedAt: now,
    };

    this.routes.set(route.id, route);

    return {
      success: true,
      data: this.copyRoute(route),
    };
  }

  recordReview(
    request: RecordAuthorizationReviewRequest
  ): AuthorizationRouterResult<AuthorizationRoute> {
    const route = this.routes.get(request.routeId);

    if (!route) {
      return {
        success: false,
        error: "Authorization route not found.",
      };
    }

    if (route.status !== "pending") {
      return {
        success: false,
        error: "This authorization route is no longer pending.",
      };
    }

    const assignedReviewer = route.reviewers.find(
      (reviewer) =>
        reviewer.reviewerId === request.reviewerId
    );

    if (!assignedReviewer) {
      return {
        success: false,
        error: "Reviewer is not assigned to this route.",
      };
    }

    const alreadyReviewed = route.reviews.some(
      (review) => review.reviewerId === request.reviewerId
    );

    if (alreadyReviewed) {
      return {
        success: false,
        error: "Reviewer has already submitted a review.",
      };
    }

    if (!request.comments.trim()) {
      return {
        success: false,
        error: "Review comments are required.",
      };
    }

    if (
      request.authorizationReference !== undefined &&
      !request.authorizationReference.trim()
    ) {
      return {
        success: false,
        error: "Authorization reference cannot be empty.",
      };
    }

    const review: AuthorizationReview = {
      reviewerId: assignedReviewer.reviewerId,
      reviewerRole: assignedReviewer.role,
      decision: request.decision,
      comments: request.comments,
      reviewedAt: this.clock().toISOString(),
      ...(request.authorizationReference
        ? {
            authorizationReference:
              request.authorizationReference,
          }
        : {}),
    };

    route.reviews.push(review);

    if (request.decision === "rejected") {
      route.status = "rejected";
    } else if (request.decision === "returned") {
      route.status = "returned";
    } else {
      const approvalCount = route.reviews.filter(
        (item) => item.decision === "approved"
      ).length;

      if (approvalCount >= route.requiredApprovals) {
        route.status = "approved";
      }
    }

    route.updatedAt = this.clock().toISOString();

    return {
      success: true,
      data: this.copyRoute(route),
    };
  }

  getRoute(
    routeId: string
  ): AuthorizationRouterResult<AuthorizationRoute> {
    const route = this.routes.get(routeId);

    if (!route) {
      return {
        success: false,
        error: "Authorization route not found.",
      };
    }

    return {
      success: true,
      data: this.copyRoute(route),
    };
  }

  getRoutesForDecision(
    decisionId: string
  ): AuthorizationRoute[] {
    return Array.from(this.routes.values())
      .filter((route) => route.decisionId === decisionId)
      .map((route) => this.copyRoute(route));
  }

  cancelRoute(
    routeId: string
  ): AuthorizationRouterResult<AuthorizationRoute> {
    const route = this.routes.get(routeId);

    if (!route) {
      return {
        success: false,
        error: "Authorization route not found.",
      };
    }

    if (route.status !== "pending") {
      return {
        success: false,
        error: "Only pending routes can be cancelled.",
      };
    }

    route.status = "cancelled";
    route.updatedAt = this.clock().toISOString();

    return {
      success: true,
      data: this.copyRoute(route),
    };
  }

  private copyRoute(route: AuthorizationRoute): AuthorizationRoute {
    return {
      ...route,
      reviewers: route.reviewers.map((reviewer) => ({
        ...reviewer,
      })),
      reviews: route.reviews.map((review) => ({
        ...review,
      })),
    };
  }
}
