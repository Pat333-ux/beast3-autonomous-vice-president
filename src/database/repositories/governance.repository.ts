
import { randomUUID } from "node:crypto";

export interface GovernanceQueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

export interface GovernanceQueryExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    values?: unknown[]
  ): Promise<GovernanceQueryResult<T>>;
}

export interface GovernanceDatabase extends GovernanceQueryExecutor {
  transaction<T>(
    callback: (executor: GovernanceQueryExecutor) => Promise<T>
  ): Promise<T>;
}

export type GovernanceRecordStatus =
  | "ACTIVE"
  | "PENDING"
  | "SUSPENDED"
  | "REVOKED"
  | "EXPIRED";

export type DelegationScope =
  | "READ_ONLY"
  | "ROUTINE_OPERATIONS"
  | "PROGRAM_COORDINATION"
  | "REPORTING"
  | "LIMITED_ADMINISTRATION";

export interface CreatePolicyVersionInput {
  policyKey: string;
  version: string;
  policyDocument: Record<string, unknown>;
  createdBy: string;
  approvalReference?: string;
  activate?: boolean;
}

export interface PolicyVersionRecord {
  id: string;
  policy_key: string;
  version: string;
  policy_document: Record<string, unknown>;
  document_hash: string;
  status: GovernanceRecordStatus;
  created_by: string;
  approval_reference: string | null;
  created_at: Date;
  activated_at: Date | null;
}

export interface CreateDelegationInput {
  delegationReference: string;
  delegatorId: string;
  delegateId: string;
  scope: DelegationScope[];
  permittedActions: string[];
  policyVersion: string;
  authorizationReference: string;
  effectiveAt: Date;
  expiresAt: Date;
}

export interface DelegationRecord {
  id: string;
  delegation_reference: string;
  delegator_id: string;
  delegate_id: string;
  scope: DelegationScope[];
  permitted_actions: string[];
  policy_version: string;
  authorization_reference: string;
  status: GovernanceRecordStatus;
  effective_at: Date;
  expires_at: Date;
  created_at: Date;
  revoked_at: Date | null;
  revoked_by: string | null;
  revocation_reason: string | null;
}

export interface DelegationRevocationInput {
  delegationReference: string;
  revokedBy: string;
  reason: string;
}

export interface GovernanceFilters {
  status?: GovernanceRecordStatus;
  limit?: number;
  offset?: number;
}

export class GovernanceRepositoryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_INPUT"
      | "NOT_FOUND"
      | "CONFLICT"
      | "DATABASE_ERROR"
  ) {
    super(message);
    this.name = "GovernanceRepositoryError";
  }
}

const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 25;

const VALID_SCOPES: DelegationScope[] = [
  "READ_ONLY",
  "ROUTINE_OPERATIONS",
  "PROGRAM_COORDINATION",
  "REPORTING",
  "LIMITED_ADMINISTRATION"
];

const VALID_STATUSES: GovernanceRecordStatus[] = [
  "ACTIVE",
  "PENDING",
  "SUSPENDED",
  "REVOKED",
  "EXPIRED"
];

function requiredText(value: string, field: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new GovernanceRepositoryError(
      `${field} is required.`,
      "INVALID_INPUT"
    );
  }

  return normalized;
}

function validatePage(
  value: number | undefined,
  fallback: number,
  maximum: number
): number {
  const selected = value ?? fallback;

  if (
    !Number.isInteger(selected) ||
    selected < 0 ||
    selected > maximum
  ) {
    throw new GovernanceRepositoryError(
      "Invalid pagination value.",
      "INVALID_INPUT"
    );
  }

  return selected;
}

function validateDate(value: Date, field: string): void {
  if (!Number.isFinite(value.getTime())) {
    throw new GovernanceRepositoryError(
      `${field} must be a valid date.`,
      "INVALID_INPUT"
    );
  }
}

function validateScope(scope: DelegationScope[]): void {
  if (!Array.isArray(scope) || scope.length === 0) {
    throw new GovernanceRepositoryError(
      "At least one delegation scope is required.",
      "INVALID_INPUT"
    );
  }

  if (scope.some((item) => !VALID_SCOPES.includes(item))) {
    throw new GovernanceRepositoryError(
      "Delegation contains an unsupported scope.",
      "INVALID_INPUT"
    );
  }

  if (new Set(scope).size !== scope.length) {
    throw new GovernanceRepositoryError(
      "Delegation scopes must not contain duplicates.",
      "INVALID_INPUT"
    );
  }
}

/**
 * Persistent repository for governance policies and executive delegations.
 *
 * This component stores governance records. It does not appoint officers,
 * establish legal succession, verify a human's legal authority, or replace
 * constitutional, board, member, or other required approval procedures.
 */
export class GovernanceRepository {
  constructor(private readonly database: GovernanceDatabase) {}

  /**
   * Creates an immutable policy version.
   *
   * Activation is permitted only when an approval reference is supplied.
   * The reference is evidence metadata, not independent proof of approval.
   */
  async createPolicyVersion(
    input: CreatePolicyVersionInput
  ): Promise<PolicyVersionRecord> {
    const policyKey = requiredText(input.policyKey, "policyKey");
    const version = requiredText(input.version, "version");
    const createdBy = requiredText(input.createdBy, "createdBy");

    if (
      !input.policyDocument ||
      typeof input.policyDocument !== "object" ||
      Array.isArray(input.policyDocument)
    ) {
      throw new GovernanceRepositoryError(
        "Policy document must be a JSON object.",
        "INVALID_INPUT"
      );
    }

    if (
      input.activate &&
      !input.approvalReference?.trim()
    ) {
      throw new GovernanceRepositoryError(
        "An approval reference is required to activate a policy.",
        "INVALID_INPUT"
      );
    }

    const serialized = JSON.stringify(input.policyDocument);
    const documentHash = await this.hashDocument(serialized);
    const id = randomUUID();

    try {
      return await this.database.transaction(async (transaction) => {
        const inserted = await transaction.query<PolicyVersionRecord>(
          `
            INSERT INTO governance_policies (
              id,
              policy_key,
              version,
              policy_document,
              document_hash,
              status,
              created_by,
              approval_reference,
              created_at,
              activated_at
            )
            VALUES (
              $1, $2, $3, $4::jsonb, $5,
              'PENDING', $6, $7, NOW(), NULL
            )
            ON CONFLICT (policy_key, version) DO NOTHING
            RETURNING *
          `,
          [
            id,
            policyKey,
            version,
            serialized,
            documentHash,
            createdBy,
            input.approvalReference?.trim() || null
          ]
        );

        const record = inserted.rows[0];

        if (!record) {
          throw new GovernanceRepositoryError(
            "This policy key and version already exist.",
            "CONFLICT"
          );
        }

        if (input.activate) {
          await transaction.query(
            `
              UPDATE governance_policies
              SET status = 'SUSPENDED'
              WHERE policy_key = $1
                AND status = 'ACTIVE'
            `,
            [policyKey]
          );

          const activated = await transaction.query<PolicyVersionRecord>(
            `
              UPDATE governance_policies
              SET status = 'ACTIVE', activated_at = NOW()
              WHERE id = $1 AND status = 'PENDING'
              RETURNING *
            `,
            [id]
          );

          if (!activated.rows[0]) {
            throw new GovernanceRepositoryError(
              "Policy activation failed.",
              "DATABASE_ERROR"
            );
          }

          return activated.rows[0];
        }

        return record;
      });
    } catch (error) {
      if (error instanceof GovernanceRepositoryError) {
        throw error;
      }

      throw new GovernanceRepositoryError(
        "Unable to create policy version.",
        "DATABASE_ERROR"
      );
    }
  }

  async getPolicyVersion(
    policyKey: string,
    version: string
  ): Promise<PolicyVersionRecord | null> {
    const key = requiredText(policyKey, "policyKey");
    const policyVersion = requiredText(version, "version");

    try {
      const result = await this.database.query<PolicyVersionRecord>(
        `
          SELECT *
          FROM governance_policies
          WHERE policy_key = $1 AND version = $2
          LIMIT 1
        `,
        [key, policyVersion]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new GovernanceRepositoryError(
        "Unable to retrieve policy version.",
        "DATABASE_ERROR"
      );
    }
  }

  async getActivePolicy(
    policyKey: string
  ): Promise<PolicyVersionRecord | null> {
    const key = requiredText(policyKey, "policyKey");

    try {
      const result = await this.database.query<PolicyVersionRecord>(
        `
          SELECT *
          FROM governance_policies
          WHERE policy_key = $1 AND status = 'ACTIVE'
          ORDER BY activated_at DESC
          LIMIT 1
        `,
        [key]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new GovernanceRepositoryError(
        "Unable to retrieve active policy.",
        "DATABASE_ERROR"
      );
    }
  }

  async createDelegation(
    input: CreateDelegationInput
  ): Promise<DelegationRecord> {
    const delegationReference = requiredText(
      input.delegationReference,
      "delegationReference"
    );
    const delegatorId = requiredText(input.delegatorId, "delegatorId");
    const delegateId = requiredText(input.delegateId, "delegateId");
    const policyVersion = requiredText(input.policyVersion, "policyVersion");
    const authorizationReference = requiredText(
      input.authorizationReference,
      "authorizationReference"
    );

    validateScope(input.scope);
    validateDate(input.effectiveAt, "effectiveAt");
    validateDate(input.expiresAt, "expiresAt");

    if (delegatorId === delegateId) {
      throw new GovernanceRepositoryError(
        "A delegation cannot be issued to the delegator themselves.",
        "INVALID_INPUT"
      );
    }

    if (input.expiresAt.getTime() <= input.effectiveAt.getTime()) {
      throw new GovernanceRepositoryError(
        "Delegation expiry must be later than its effective date.",
        "INVALID_INPUT"
      );
    }

    if (
      !Array.isArray(input.permittedActions) ||
      input.permittedActions.length === 0 ||
      input.permittedActions.some(
        (action) => typeof action !== "string" || !action.trim()
      )
    ) {
      throw new GovernanceRepositoryError(
        "At least one permitted action is required.",
        "INVALID_INPUT"
      );
    }

    const actions = [
      ...new Set(input.permittedActions.map((action) => action.trim()))
    ];

    const id = randomUUID();

    try {
      return await this.database.transaction(async (transaction) => {
        const policy = await transaction.query<{
          id: string;
          status: string;
        }>(
          `
            SELECT id, status
            FROM governance_policies
            WHERE version = $1 AND status = 'ACTIVE'
            LIMIT 1
          `,
          [policyVersion]
        );

        if (!policy.rows[0]) {
          throw new GovernanceRepositoryError(
            "Delegation references a policy version that is not active.",
            "CONFLICT"
          );
        }

        const result = await transaction.query<DelegationRecord>(
          `
            INSERT INTO executive_delegations (
              id,
              delegation_reference,
              delegator_id,
              delegate_id,
              scope,
              permitted_actions,
              policy_version,
              authorization_reference,
              status,
              effective_at,
              expires_at,
              created_at
            )
            VALUES (
              $1, $2, $3, $4, $5, $6, $7, $8,
              'PENDING', $9, $10, NOW()
            )
            ON CONFLICT (delegation_reference) DO NOTHING
            RETURNING *
          `,
          [
            id,
            delegationReference,
            delegatorId,
            delegateId,
            input.scope,
            actions,
            policyVersion,
            authorizationReference,
            input.effectiveAt,
            input.expiresAt
          ]
        );

        if (!result.rows[0]) {
          throw new GovernanceRepositoryError(
            "Delegation reference already exists.",
            "CONFLICT"
          );
        }

        return result.rows[0];
      });
    } catch (error) {
      if (error instanceof GovernanceRepositoryError) {
        throw error;
      }

      throw new GovernanceRepositoryError(
        "Unable to create executive delegation.",
        "DATABASE_ERROR"
      );
    }
  }

  async activateDelegation(
    delegationReference: string,
    authorizationReference: string
  ): Promise<DelegationRecord> {
    const reference = requiredText(
      delegationReference,
      "delegationReference"
    );
    const authorization = requiredText(
      authorizationReference,
      "authorizationReference"
    );

    try {
      const result = await this.database.query<DelegationRecord>(
        `
          UPDATE executive_delegations
          SET status = 'ACTIVE',
              authorization_reference = $2
          WHERE delegation_reference = $1
            AND status = 'PENDING'
            AND effective_at <= NOW()
            AND expires_at > NOW()
          RETURNING *
        `,
        [reference, authorization]
      );

      if (!result.rows[0]) {
        throw new GovernanceRepositoryError(
          "Delegation could not be activated. It may be missing, expired, or not pending.",
          "CONFLICT"
        );
      }

      return result.rows[0];
    } catch (error) {
      if (error instanceof GovernanceRepositoryError) {
        throw error;
      }

      throw new GovernanceRepositoryError(
        "Unable to activate delegation.",
        "DATABASE_ERROR"
      );
    }
  }

  async revokeDelegation(
    input: DelegationRevocationInput
  ): Promise<DelegationRecord> {
    const reference = requiredText(
      input.delegationReference,
      "delegationReference"
    );
    const revokedBy = requiredText(input.revokedBy, "revokedBy");
    const reason = requiredText(input.reason, "reason");

    try {
      const result = await this.database.query<DelegationRecord>(
        `
          UPDATE executive_delegations
          SET status = 'REVOKED',
              revoked_at = NOW(),
              revoked_by = $2,
              revocation_reason = $3
          WHERE delegation_reference = $1
            AND status IN ('ACTIVE', 'PENDING', 'SUSPENDED')
          RETURNING *
        `,
        [reference, revokedBy, reason]
      );

      if (!result.rows[0]) {
        throw new GovernanceRepositoryError(
          "Delegation was not found or cannot be revoked.",
          "CONFLICT"
        );
      }

      return result.rows[0];
    } catch (error) {
      if (error instanceof GovernanceRepositoryError) {
        throw error;
      }

      throw new GovernanceRepositoryError(
        "Unable to revoke delegation.",
        "DATABASE_ERROR"
      );
    }
  }

  async getDelegation(
    delegationReference: string
  ): Promise<DelegationRecord | null> {
    const reference = requiredText(
      delegationReference,
      "delegationReference"
    );

    try {
      const result = await this.database.query<DelegationRecord>(
        `
          SELECT *
          FROM executive_delegations
          WHERE delegation_reference = $1
          LIMIT 1
        `,
        [reference]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new GovernanceRepositoryError(
        "Unable to retrieve delegation.",
        "DATABASE_ERROR"
      );
    }
  }

  async listDelegations(
    filters: GovernanceFilters = {}
  ): Promise<DelegationRecord[]> {
    const limit = validatePage(
      filters.limit,
      DEFAULT_LIMIT,
      MAX_LIMIT
    );
    const offset = validatePage(
      filters.offset,
      0,
      1_000_000
    );

    const values: unknown[] = [];
    const conditions: string[] = [];

    if (filters.status) {
      if (!VALID_STATUSES.includes(filters.status)) {
        throw new GovernanceRepositoryError(
          "Invalid delegation status.",
          "INVALID_INPUT"
        );
      }

      values.push(filters.status);
      conditions.push(`status = $${values.length}`);
    }

    values.push(limit);
    const limitParameter = values.length;

    values.push(offset);
    const offsetParameter = values.length;

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    try {
      const result = await this.database.query<DelegationRecord>(
        `
          SELECT *
          FROM executive_delegations
          ${whereClause}
          ORDER BY created_at DESC
          LIMIT $${limitParameter}
          OFFSET $${offsetParameter}
        `,
        values
      );

      return result.rows;
    } catch {
      throw new GovernanceRepositoryError(
        "Unable to list delegations.",
        "DATABASE_ERROR"
      );
    }
  }

  async expireDelegations(): Promise<number> {
    try {
      const result = await this.database.query(
        `
          UPDATE executive_delegations
          SET status = 'EXPIRED'
          WHERE status IN ('ACTIVE', 'PENDING')
            AND expires_at <= NOW()
        `
      );

      return result.rowCount ?? 0;
    } catch {
      throw new GovernanceRepositoryError(
        "Unable to expire delegations.",
        "DATABASE_ERROR"
      );
    }
  }

  private async hashDocument(document: string): Promise<string> {
    const { createHash } = await import("node:crypto");

    return createHash("sha256")
      .update(document, "utf8")
      .digest("hex");
  }
}
