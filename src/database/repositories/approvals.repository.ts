
import { randomUUID } from "node:crypto";

/**
 * Persistence contract required by this repository.
 *
 * DatabaseConnection should provide:
 * - query(): parameterized SQL execution
 * - transaction(): a callback executed on one database transaction
 *
 * The transaction executor must expose query() with the same result shape.
 */
export interface ApprovalQueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

export interface ApprovalQueryExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    values?: unknown[]
  ): Promise<ApprovalQueryResult<T>>;
}

export interface ApprovalDatabase extends ApprovalQueryExecutor {
  transaction<T>(
    callback: (executor: ApprovalQueryExecutor) => Promise<T>
  ): Promise<T>;
}

export type ApprovalStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "EXPIRED"
  | "CANCELLED";

export type ApprovalRiskLevel =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface CreateApprovalRequestInput {
  requestId: string;
  requesterId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  riskLevel: ApprovalRiskLevel;
  policyVersion: string;
  expiresAt?: Date;
  requestPayload?: Record<string, unknown>;
}

export interface ApprovalRequestRecord {
  id: string;
  request_id: string;
  requester_id: string;
  action: string;
  resource_type: string;
  resource_id: string | null;
  risk_level: ApprovalRiskLevel;
  status: ApprovalStatus;
  policy_version: string;
  request_payload: Record<string, unknown>;
  requested_at: Date;
  expires_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface RecordApprovalDecisionInput {
  approvalRequestId: string;
  reviewerId: string;
  decision: "APPROVED" | "REJECTED";
  rationale: string;
  authorizationReference: string;
}

export interface ApprovalDecisionRecord {
  id: string;
  approval_request_id: string;
  reviewer_id: string;
  decision: "APPROVED" | "REJECTED";
  rationale: string;
  authorization_reference: string;
  decided_at: Date;
}

export interface ApprovalQueueFilters {
  riskLevel?: ApprovalRiskLevel;
  requesterId?: string;
  limit?: number;
  offset?: number;
}

export class ApprovalRepositoryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_INPUT"
      | "NOT_FOUND"
      | "CONFLICT"
      | "DATABASE_ERROR"
  ) {
    super(message);
    this.name = "ApprovalRepositoryError";
  }
}

const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 25;

function requireText(value: string, field: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new ApprovalRepositoryError(
      `${field} is required.`,
      "INVALID_INPUT"
    );
  }

  return normalized;
}

function validatePageValue(
  value: number | undefined,
  fallback: number,
  maximum: number
): number {
  const selected = value ?? fallback;

  if (!Number.isInteger(selected) || selected < 0 || selected > maximum) {
    throw new ApprovalRepositoryError(
      "Pagination values are outside the permitted range.",
      "INVALID_INPUT"
    );
  }

  return selected;
}

/**
 * Stores approval requests and decisions.
 *
 * This repository persists records only. It does not establish legal authority,
 * independently verify signatures, authorize payments, or execute requested
 * operations. Those checks must occur in the authorization and approval
 * services before an approved request is acted upon.
 */
export class ApprovalsRepository {
  constructor(private readonly database: ApprovalDatabase) {}

  /**
   * Creates a pending approval request.
   * The request_id is treated as an idempotency key.
   */
  async createRequest(
    input: CreateApprovalRequestInput
  ): Promise<ApprovalRequestRecord> {
    const requestId = requireText(input.requestId, "requestId");
    const requesterId = requireText(input.requesterId, "requesterId");
    const action = requireText(input.action, "action");
    const resourceType = requireText(input.resourceType, "resourceType");
    const policyVersion = requireText(input.policyVersion, "policyVersion");

    if (!["LOW", "MEDIUM", "HIGH", "CRITICAL"].includes(input.riskLevel)) {
      throw new ApprovalRepositoryError(
        "Invalid approval risk level.",
        "INVALID_INPUT"
      );
    }

    if (
      input.expiresAt &&
      (!Number.isFinite(input.expiresAt.getTime()) ||
        input.expiresAt.getTime() <= Date.now())
    ) {
      throw new ApprovalRepositoryError(
        "Approval expiry must be a valid future date.",
        "INVALID_INPUT"
      );
    }

    const id = randomUUID();

    try {
      const result = await this.database.query<ApprovalRequestRecord>(
        `
          INSERT INTO approval_requests (
            id,
            request_id,
            requester_id,
            action,
            resource_type,
            resource_id,
            risk_level,
            status,
            policy_version,
            request_payload,
            requested_at,
            expires_at,
            created_at,
            updated_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            'PENDING', $8, $9::jsonb, NOW(), $10, NOW(), NOW()
          )
          ON CONFLICT (request_id) DO NOTHING
          RETURNING *
        `,
        [
          id,
          requestId,
          requesterId,
          action,
          resourceType,
          input.resourceId?.trim() || null,
          input.riskLevel,
          policyVersion,
          JSON.stringify(input.requestPayload ?? {}),
          input.expiresAt ?? null
        ]
      );

      if (result.rows[0]) {
        return result.rows[0];
      }

      // A repeated request ID is accepted only when it represents the same
      // requester and operation. It is not silently reused for another action.
      const existing = await this.getRequestByRequestId(requestId);

      if (
        existing &&
        existing.requester_id === requesterId &&
        existing.action === action &&
        existing.resource_type === resourceType &&
        existing.resource_id === (input.resourceId?.trim() || null)
      ) {
        return existing;
      }

      throw new ApprovalRepositoryError(
        "The request ID already belongs to a different approval request.",
        "CONFLICT"
      );
    } catch (error) {
      if (error instanceof ApprovalRepositoryError) {
        throw error;
      }

      throw new ApprovalRepositoryError(
        "Unable to create approval request.",
        "DATABASE_ERROR"
      );
    }
  }

  async getRequestById(
    id: string
  ): Promise<ApprovalRequestRecord | null> {
    const requestId = requireText(id, "id");

    try {
      const result = await this.database.query<ApprovalRequestRecord>(
        `SELECT * FROM approval_requests WHERE id = $1 LIMIT 1`,
        [requestId]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new ApprovalRepositoryError(
        "Unable to retrieve approval request.",
        "DATABASE_ERROR"
      );
    }
  }

  async getRequestByRequestId(
    requestId: string
  ): Promise<ApprovalRequestRecord | null> {
    const normalized = requireText(requestId, "requestId");

    try {
      const result = await this.database.query<ApprovalRequestRecord>(
        `SELECT * FROM approval_requests WHERE request_id = $1 LIMIT 1`,
        [normalized]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new ApprovalRepositoryError(
        "Unable to retrieve approval request.",
        "DATABASE_ERROR"
      );
    }
  }

  async listPending(
    filters: ApprovalQueueFilters = {}
  ): Promise<ApprovalRequestRecord[]> {
    const limit = validatePageValue(
      filters.limit,
      DEFAULT_PAGE_SIZE,
      MAX_PAGE_SIZE
    );
    const offset = validatePageValue(
      filters.offset,
      0,
      1_000_000
    );

    const values: unknown[] = [];
    const conditions = [`status = 'PENDING'`];

    if (filters.riskLevel) {
      values.push(filters.riskLevel);
      conditions.push(`risk_level = $${values.length}`);
    }

    if (filters.requesterId) {
      values.push(requireText(filters.requesterId, "requesterId"));
      conditions.push(`requester_id = $${values.length}`);
    }

    values.push(limit);
    const limitParameter = values.length;

    values.push(offset);
    const offsetParameter = values.length;

    try {
      const result = await this.database.query<ApprovalRequestRecord>(
        `
          SELECT *
          FROM approval_requests
          WHERE ${conditions.join(" AND ")}
          ORDER BY
            CASE risk_level
              WHEN 'CRITICAL' THEN 1
              WHEN 'HIGH' THEN 2
              WHEN 'MEDIUM' THEN 3
              ELSE 4
            END,
            requested_at ASC
          LIMIT $${limitParameter}
          OFFSET $${offsetParameter}
        `,
        values
      );

      return result.rows;
    } catch {
      throw new ApprovalRepositoryError(
        "Unable to list pending approval requests.",
        "DATABASE_ERROR"
      );
    }
  }

  /**
   * Records a human decision and updates the request in one transaction.
   *
   * authorizationReference is retained as evidence metadata. This method
   * does not verify that reference or prove the reviewer has authority.
   * The caller must verify reviewer identity and authorization independently.
   */
  async recordDecision(
    input: RecordApprovalDecisionInput
  ): Promise<ApprovalDecisionRecord> {
    const approvalRequestId = requireText(
      input.approvalRequestId,
      "approvalRequestId"
    );
    const reviewerId = requireText(input.reviewerId, "reviewerId");
    const rationale = requireText(input.rationale, "rationale");
    const authorizationReference = requireText(
      input.authorizationReference,
      "authorizationReference"
    );

    if (!["APPROVED", "REJECTED"].includes(input.decision)) {
      throw new ApprovalRepositoryError(
        "Decision must be APPROVED or REJECTED.",
        "INVALID_INPUT"
      );
    }

    try {
      return await this.database.transaction(async (transaction) => {
        const locked = await transaction.query<ApprovalRequestRecord>(
          `
            SELECT *
            FROM approval_requests
            WHERE id = $1
            FOR UPDATE
          `,
          [approvalRequestId]
        );

        const request = locked.rows[0];

        if (!request) {
          throw new ApprovalRepositoryError(
            "Approval request was not found.",
            "NOT_FOUND"
          );
        }

        if (request.status !== "PENDING") {
          throw new ApprovalRepositoryError(
            `Approval request is not pending; current status is ${request.status}.`,
            "CONFLICT"
          );
        }

        if (
          request.expires_at &&
          new Date(request.expires_at).getTime() <= Date.now()
        ) {
          await transaction.query(
            `
              UPDATE approval_requests
              SET status = 'EXPIRED', updated_at = NOW()
              WHERE id = $1 AND status = 'PENDING'
            `,
            [approvalRequestId]
          );

          throw new ApprovalRepositoryError(
            "Approval request has expired.",
            "CONFLICT"
          );
        }

        // A requester cannot approve their own request.
        if (
          input.decision === "APPROVED" &&
          request.requester_id === reviewerId
        ) {
          throw new ApprovalRepositoryError(
            "A requester cannot approve their own request.",
            "CONFLICT"
          );
        }

        // Critical-risk approvals are deliberately blocked at this layer.
        // A separate, explicitly authorized human governance process is
        // required; persistence must not bypass that control.
        if (
          input.decision === "APPROVED" &&
          request.risk_level === "CRITICAL"
        ) {
          throw new ApprovalRepositoryError(
            "Critical-risk requests cannot be approved through this workflow.",
            "CONFLICT"
          );
        }

        const decisionId = randomUUID();

        const inserted = await transaction.query<ApprovalDecisionRecord>(
          `
            INSERT INTO approval_decisions (
              id,
              approval_request_id,
              reviewer_id,
              decision,
              rationale,
              authorization_reference,
              decided_at
            )
            VALUES ($1, $2, $3, $4, $5, $6, NOW())
            RETURNING *
          `,
          [
            decisionId,
            approvalRequestId,
            reviewerId,
            input.decision,
            rationale,
            authorizationReference
          ]
        );

        await transaction.query(
          `
            UPDATE approval_requests
            SET status = $2, updated_at = NOW()
            WHERE id = $1 AND status = 'PENDING'
          `,
          [approvalRequestId, input.decision]
        );

        const decision = inserted.rows[0];

        if (!decision) {
          throw new ApprovalRepositoryError(
            "Approval decision was not persisted.",
            "DATABASE_ERROR"
          );
        }

        return decision;
      });
    } catch (error) {
      if (error instanceof ApprovalRepositoryError) {
        throw error;
      }

      throw new ApprovalRepositoryError(
        "Unable to record approval decision.",
        "DATABASE_ERROR"
      );
    }
  }

  async listDecisions(
    approvalRequestId: string
  ): Promise<ApprovalDecisionRecord[]> {
    const id = requireText(approvalRequestId, "approvalRequestId");

    try {
      const result = await this.database.query<ApprovalDecisionRecord>(
        `
          SELECT *
          FROM approval_decisions
          WHERE approval_request_id = $1
          ORDER BY decided_at ASC
        `,
        [id]
      );

      return result.rows;
    } catch {
      throw new ApprovalRepositoryError(
        "Unable to retrieve approval decisions.",
        "DATABASE_ERROR"
      );
    }
  }

  /**
   * Marks expired pending requests as EXPIRED.
   * Intended for a scheduled worker; it does not approve or execute anything.
   */
  async expirePendingRequests(): Promise<number> {
    try {
      const result = await this.database.query(
        `
          UPDATE approval_requests
          SET status = 'EXPIRED', updated_at = NOW()
          WHERE status = 'PENDING'
            AND expires_at IS NOT NULL
            AND expires_at <= NOW()
        `
      );

      return result.rowCount ?? 0;
    } catch {
      throw new ApprovalRepositoryError(
        "Unable to expire pending approval requests.",
        "DATABASE_ERROR"
      );
    }
  }
}
