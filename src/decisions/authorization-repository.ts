
/**
 * BEAST 3.0
 * Executive Vice President Engine
 *
 * Phase 8 — Persistent Authorization Repository
 *
 * Defines the storage contract and PostgreSQL
 * implementation for authorization routes.
 *
 * This repository stores authorization data.
 * It does not independently verify identity or authority.
 */

import type { PostgreSQLClient } from "./decision-ledger-repository";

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

export interface AuthorizationRouteRecord {
  id: string;
  decisionId: string;
  reviewers: AuthorizationReviewer[];
  reviews: AuthorizationReview[];
  status: AuthorizationRouteStatus;
  requiredApprovals: number;
  createdAt: string;
  updatedAt: string;
}

export interface AuthorizationRouteFilter {
  decisionId?: string;
  status?: AuthorizationRouteStatus;
  reviewerId?: string;
  limit?: number;
  offset?: number;
}

export interface AuthorizationRoutePage {
  routes: AuthorizationRouteRecord[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuthorizationRepository {
  create(
    route: AuthorizationRouteRecord
  ): Promise<AuthorizationRouteRecord>;

  findById(
    routeId: string
  ): Promise<AuthorizationRouteRecord | null>;

  update(
    route: AuthorizationRouteRecord,
    expectedUpdatedAt: string
  ): Promise<AuthorizationRouteRecord>;

  list(
    filter?: AuthorizationRouteFilter
  ): Promise<AuthorizationRoutePage>;

  deleteUnsubmitted(
    routeId: string
  ): Promise<boolean>;
}

interface AuthorizationRouteRow {
  id: string;
  decision_id: string;
  reviewers: AuthorizationReviewer[];
  reviews: AuthorizationReview[];
  status: AuthorizationRouteStatus;
  required_approvals: number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface CountRow {
  total: string | number;
}

export class AuthorizationRepositoryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "NOT_FOUND"
      | "CONFLICT"
      | "INVALID_DATA"
      | "PERSISTENCE_FAILURE"
  ) {
    super(message);
    this.name = "AuthorizationRepositoryError";
  }
}

function toIsoString(value: Date | string): string {
  const date = value instanceof Date
    ? value
    : new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new AuthorizationRepositoryError(
      "Invalid authorization timestamp.",
      "INVALID_DATA"
    );
  }

  return date.toISOString();
}

function mapRouteRow(
  row: AuthorizationRouteRow
): AuthorizationRouteRecord {
  return {
    id: row.id,
    decisionId: row.decision_id,
    reviewers: row.reviewers,
    reviews: row.reviews,
    status: row.status,
    requiredApprovals: row.required_approvals,
    createdAt: toIsoString(row.created_at),
    updatedAt: toIsoString(row.updated_at),
  };
}

function validateRoute(
  route: AuthorizationRouteRecord
): void {
  if (!route.id.trim()) {
    throw new AuthorizationRepositoryError(
      "Authorization route ID is required.",
      "INVALID_DATA"
    );
  }

  if (!route.decisionId.trim()) {
    throw new AuthorizationRepositoryError(
      "Decision ID is required.",
      "INVALID_DATA"
    );
  }

  if (
    route.reviewers.length === 0 ||
    route.requiredApprovals < 1 ||
    route.requiredApprovals > route.reviewers.length
  ) {
    throw new AuthorizationRepositoryError(
      "Invalid reviewer or approval configuration.",
      "INVALID_DATA"
    );
  }

  const reviewerIds = route.reviewers.map(
    (reviewer) => reviewer.reviewerId
  );

  if (
    reviewerIds.some((id) => !id.trim()) ||
    new Set(reviewerIds).size !== reviewerIds.length
  ) {
    throw new AuthorizationRepositoryError(
      "Reviewer IDs must be nonempty and unique.",
      "INVALID_DATA"
    );
  }

  const assigned = new Set(reviewerIds);

  for (const review of route.reviews) {
    if (!assigned.has(review.reviewerId)) {
      throw new AuthorizationRepositoryError(
        "A review belongs to an unassigned reviewer.",
        "INVALID_DATA"
      );
    }
  }
}

export class PostgreSQLAuthorizationRepository
  implements AuthorizationRepository {

  constructor(
    private readonly database: PostgreSQLClient
  ) {}

  async create(
    route: AuthorizationRouteRecord
  ): Promise<AuthorizationRouteRecord> {
    validateRoute(route);

    try {
      const result = await this.database.query<AuthorizationRouteRow>(
        `
        INSERT INTO authorization_routes (
          id,
          decision_id,
          reviewers,
          reviews,
          status,
          required_approvals,
          created_at,
          updated_at
        )
        VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6, $7, $8)
        RETURNING *
        `,
        [
          route.id,
          route.decisionId,
          JSON.stringify(route.reviewers),
          JSON.stringify(route.reviews),
          route.status,
          route.requiredApprovals,
          route.createdAt,
          route.updatedAt,
        ]
      );

      if (!result.rows[0]) {
        throw new Error("Database returned no authorization route.");
      }

      return mapRouteRow(result.rows[0]);
    } catch (error) {
      if (error instanceof AuthorizationRepositoryError) {
        throw error;
      }

      throw new AuthorizationRepositoryError(
        error instanceof Error
          ? error.message
          : "Unable to create authorization route.",
        "PERSISTENCE_FAILURE"
      );
    }
  }

  async findById(
    routeId: string
  ): Promise<AuthorizationRouteRecord | null> {
    try {
      const result = await this.database.query<AuthorizationRouteRow>(
        `
        SELECT *
        FROM authorization_routes
        WHERE id = $1
        LIMIT 1
        `,
        [routeId]
      );

      return result.rows[0]
        ? mapRouteRow(result.rows[0])
        : null;
    } catch {
      throw new AuthorizationRepositoryError(
        "Unable to retrieve authorization route.",
        "PERSISTENCE_FAILURE"
      );
    }
  }

  async update(
    route: AuthorizationRouteRecord,
    expectedUpdatedAt: string
  ): Promise<AuthorizationRouteRecord> {
    validateRoute(route);

    try {
      const result = await this.database.query<AuthorizationRouteRow>(
        `
        UPDATE authorization_routes
        SET
          reviewers = $2::jsonb,
          reviews = $3::jsonb,
          status = $4,
          required_approvals = $5,
          updated_at = NOW()
        WHERE id = $1
          AND updated_at = $6
        RETURNING *
        `,
        [
          route.id,
          JSON.stringify(route.reviewers),
          JSON.stringify(route.reviews),
          route.status,
          route.requiredApprovals,
          expectedUpdatedAt,
        ]
      );

      if (!result.rows[0]) {
        throw new AuthorizationRepositoryError(
          "Authorization route was changed or no longer exists.",
          "CONFLICT"
        );
      }

      return mapRouteRow(result.rows[0]);
    } catch (error) {
      if (error instanceof AuthorizationRepositoryError) {
        throw error;
      }

      throw new AuthorizationRepositoryError(
        "Unable to update authorization route.",
        "PERSISTENCE_FAILURE"
      );
    }
  }

  async list(
    filter: AuthorizationRouteFilter = {}
  ): Promise<AuthorizationRoutePage> {
    const limit = Math.min(
      Math.max(filter.limit ?? 50, 1),
      500
    );

    const offset = Math.max(filter.offset ?? 0, 0);

    const conditions: string[] = [];
    const parameters: unknown[] = [];

    if (filter.decisionId) {
      parameters.push(filter.decisionId);
      conditions.push(
        `decision_id = $${parameters.length}`
      );
    }

    if (filter.status) {
      parameters.push(filter.status);
      conditions.push(
        `status = $${parameters.length}`
      );
    }

    if (filter.reviewerId) {
      parameters.push(filter.reviewerId);
      conditions.push(
        `reviewers @> $${parameters.length}::jsonb`
      );
    }

    const where = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    try {
      const countResult = await this.database.query<CountRow>(
        `
        SELECT COUNT(*) AS total
        FROM authorization_routes
        ${where}
        `,
        parameters
      );

      const total = Number(
        countResult.rows[0]?.total ?? 0
      );

      const pageParameters = [
        ...parameters,
        limit,
        offset,
      ];

      const result = await this.database.query<AuthorizationRouteRow>(
        `
        SELECT *
        FROM authorization_routes
        ${where}
        ORDER BY created_at DESC
        LIMIT $${parameters.length + 1}
        OFFSET $${parameters.length + 2}
        `,
        pageParameters
      );

      return {
        routes: result.rows.map(mapRouteRow),
        total,
        limit,
        offset,
      };
    } catch {
      throw new AuthorizationRepositoryError(
        "Unable to list authorization routes.",
        "PERSISTENCE_FAILURE"
      );
    }
  }

  async deleteUnsubmitted(
    routeId: string
  ): Promise<boolean> {
    try {
      const result = await this.database.query(
        `
        DELETE FROM authorization_routes
        WHERE id = $1
          AND status = 'pending'
          AND jsonb_array_length(reviews) = 0
        `,
        [routeId]
      );

      return result.rowCount === 1;
    } catch {
      throw new AuthorizationRepositoryError(
        "Unable to delete authorization route.",
        "PERSISTENCE_FAILURE"
      );
    }
  }
}
