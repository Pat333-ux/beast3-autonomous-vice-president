
import { randomUUID } from "node:crypto";

export interface OperationsQueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

export interface OperationsQueryExecutor {
  query<T = Record<string, unknown>>(
    sql: string,
    values?: unknown[]
  ): Promise<OperationsQueryResult<T>>;
}

export interface OperationsDatabase extends OperationsQueryExecutor {
  transaction<T>(
    callback: (executor: OperationsQueryExecutor) => Promise<T>
  ): Promise<T>;
}

export type OperationalTaskStatus =
  | "PENDING"
  | "IN_PROGRESS"
  | "BLOCKED"
  | "COMPLETED"
  | "CANCELLED";

export type OperationalTaskPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "URGENT";

export type OperationalTaskRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface CreateOperationalTaskInput {
  taskReference: string;
  title: string;
  description?: string;
  department?: string;
  assignedTo?: string;
  createdBy: string;
  priority: OperationalTaskPriority;
  riskLevel: OperationalTaskRisk;
  requiresHumanApproval?: boolean;
  approvalRequestId?: string;
  dueAt?: Date;
  metadata?: Record<string, unknown>;
}

export interface OperationalTaskRecord {
  id: string;
  task_reference: string;
  title: string;
  description: string | null;
  department: string | null;
  assigned_to: string | null;
  created_by: string;
  status: OperationalTaskStatus;
  priority: OperationalTaskPriority;
  risk_level: OperationalTaskRisk;
  requires_human_approval: boolean;
  approval_request_id: string | null;
  due_at: Date | null;
  metadata: Record<string, unknown>;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
}

export interface UpdateOperationalTaskInput {
  taskId: string;
  status?: OperationalTaskStatus;
  assignedTo?: string | null;
  priority?: OperationalTaskPriority;
  description?: string;
  dueAt?: Date | null;
  actorId: string;
  reason: string;
}

export interface OperationalTaskFilters {
  status?: OperationalTaskStatus;
  department?: string;
  assignedTo?: string;
  priority?: OperationalTaskPriority;
  limit?: number;
  offset?: number;
}

export class OperationsRepositoryError extends Error {
  constructor(
    message: string,
    public readonly code:
      | "INVALID_INPUT"
      | "NOT_FOUND"
      | "CONFLICT"
      | "DATABASE_ERROR"
  ) {
    super(message);
    this.name = "OperationsRepositoryError";
  }
}

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

const VALID_STATUSES: OperationalTaskStatus[] = [
  "PENDING",
  "IN_PROGRESS",
  "BLOCKED",
  "COMPLETED",
  "CANCELLED"
];

const VALID_PRIORITIES: OperationalTaskPriority[] = [
  "LOW",
  "NORMAL",
  "HIGH",
  "URGENT"
];

const VALID_RISKS: OperationalTaskRisk[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "CRITICAL"
];

function requiredText(value: string, field: string): string {
  const normalized = value.trim();

  if (!normalized) {
    throw new OperationsRepositoryError(
      `${field} is required.`,
      "INVALID_INPUT"
    );
  }

  return normalized;
}

function validateEnum<T extends string>(
  value: string,
  allowed: readonly T[],
  field: string
): asserts value is T {
  if (!allowed.includes(value as T)) {
    throw new OperationsRepositoryError(
      `Invalid ${field}.`,
      "INVALID_INPUT"
    );
  }
}

function validatePage(
  value: number | undefined,
  fallback: number,
  maximum: number
): number {
  const result = value ?? fallback;

  if (!Number.isInteger(result) || result < 0 || result > maximum) {
    throw new OperationsRepositoryError(
      "Invalid pagination value.",
      "INVALID_INPUT"
    );
  }

  return result;
}

/**
 * PostgreSQL repository for operational task records.
 *
 * This repository manages task data and workflow state. It does not grant
 * executive authority, approve spending, establish program eligibility,
 * or authorize a task to perform an external or destructive operation.
 */
export class OperationsRepository {
  constructor(private readonly database: OperationsDatabase) {}

  async createTask(
    input: CreateOperationalTaskInput
  ): Promise<OperationalTaskRecord> {
    const taskReference = requiredText(
      input.taskReference,
      "taskReference"
    );
    const title = requiredText(input.title, "title");
    const createdBy = requiredText(input.createdBy, "createdBy");

    validateEnum(input.priority, VALID_PRIORITIES, "priority");
    validateEnum(input.riskLevel, VALID_RISKS, "riskLevel");

    if (
      input.dueAt &&
      !Number.isFinite(input.dueAt.getTime())
    ) {
      throw new OperationsRepositoryError(
        "dueAt must be a valid date.",
        "INVALID_INPUT"
      );
    }

    if (
      input.requiresHumanApproval &&
      !input.approvalRequestId?.trim()
    ) {
      throw new OperationsRepositoryError(
        "An approval request reference is required for approval-gated tasks.",
        "INVALID_INPUT"
      );
    }

    const id = randomUUID();

    try {
      const result = await this.database.query<OperationalTaskRecord>(
        `
          INSERT INTO operational_tasks (
            id,
            task_reference,
            title,
            description,
            department,
            assigned_to,
            created_by,
            status,
            priority,
            risk_level,
            requires_human_approval,
            approval_request_id,
            due_at,
            metadata,
            created_at,
            updated_at
          )
          VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            'PENDING', $8, $9, $10, $11, $12,
            $13::jsonb, NOW(), NOW()
          )
          ON CONFLICT (task_reference) DO NOTHING
          RETURNING *
        `,
        [
          id,
          taskReference,
          title,
          input.description?.trim() || null,
          input.department?.trim() || null,
          input.assignedTo?.trim() || null,
          createdBy,
          input.priority,
          input.riskLevel,
          input.requiresHumanApproval ?? false,
          input.approvalRequestId?.trim() || null,
          input.dueAt ?? null,
          JSON.stringify(input.metadata ?? {})
        ]
      );

      if (result.rows[0]) {
        return result.rows[0];
      }

      const existing = await this.getByReference(taskReference);

      if (
        existing &&
        existing.created_by === createdBy &&
        existing.title === title
      ) {
        return existing;
      }

      throw new OperationsRepositoryError(
        "Task reference already exists for a different task.",
        "CONFLICT"
      );
    } catch (error) {
      if (error instanceof OperationsRepositoryError) {
        throw error;
      }

      throw new OperationsRepositoryError(
        "Unable to create operational task.",
        "DATABASE_ERROR"
      );
    }
  }

  async getById(
    taskId: string
  ): Promise<OperationalTaskRecord | null> {
    const id = requiredText(taskId, "taskId");

    try {
      const result = await this.database.query<OperationalTaskRecord>(
        `SELECT * FROM operational_tasks WHERE id = $1 LIMIT 1`,
        [id]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new OperationsRepositoryError(
        "Unable to retrieve operational task.",
        "DATABASE_ERROR"
      );
    }
  }

  async getByReference(
    taskReference: string
  ): Promise<OperationalTaskRecord | null> {
    const reference = requiredText(taskReference, "taskReference");

    try {
      const result = await this.database.query<OperationalTaskRecord>(
        `
          SELECT *
          FROM operational_tasks
          WHERE task_reference = $1
          LIMIT 1
        `,
        [reference]
      );

      return result.rows[0] ?? null;
    } catch {
      throw new OperationsRepositoryError(
        "Unable to retrieve task by reference.",
        "DATABASE_ERROR"
      );
    }
  }

  async listTasks(
    filters: OperationalTaskFilters = {}
  ): Promise<OperationalTaskRecord[]> {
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
      validateEnum(filters.status, VALID_STATUSES, "status");
      values.push(filters.status);
      conditions.push(`status = $${values.length}`);
    }

    if (filters.priority) {
      validateEnum(filters.priority, VALID_PRIORITIES, "priority");
      values.push(filters.priority);
      conditions.push(`priority = $${values.length}`);
    }

    if (filters.department) {
      values.push(requiredText(filters.department, "department"));
      conditions.push(`department = $${values.length}`);
    }

    if (filters.assignedTo) {
      values.push(requiredText(filters.assignedTo, "assignedTo"));
      conditions.push(`assigned_to = $${values.length}`);
    }

    values.push(limit);
    const limitParameter = values.length;

    values.push(offset);
    const offsetParameter = values.length;

    const whereClause = conditions.length
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    try {
      const result = await this.database.query<OperationalTaskRecord>(
        `
          SELECT *
          FROM operational_tasks
          ${whereClause}
          ORDER BY
            CASE priority
              WHEN 'URGENT' THEN 1
              WHEN 'HIGH' THEN 2
              WHEN 'NORMAL' THEN 3
              ELSE 4
            END,
            created_at ASC
          LIMIT $${limitParameter}
          OFFSET $${offsetParameter}
        `,
        values
      );

      return result.rows;
    } catch {
      throw new OperationsRepositoryError(
        "Unable to list operational tasks.",
        "DATABASE_ERROR"
      );
    }
  }

  /**
   * Updates task state using a transaction and row lock.
   *
   * The actor and reason are required for accountability, but this method
   * does not authenticate the actor. The calling service must enforce
   * authorization and write a durable audit event.
   */
  async updateTask(
    input: UpdateOperationalTaskInput
  ): Promise<OperationalTaskRecord> {
    const taskId = requiredText(input.taskId, "taskId");
    const actorId = requiredText(input.actorId, "actorId");
    const reason = requiredText(input.reason, "reason");

    if (input.status) {
      validateEnum(input.status, VALID_STATUSES, "status");
    }

    if (input.priority) {
      validateEnum(input.priority, VALID_PRIORITIES, "priority");
    }

    if (
      input.dueAt &&
      !Number.isFinite(input.dueAt.getTime())
    ) {
      throw new OperationsRepositoryError(
        "dueAt must be a valid date.",
        "INVALID_INPUT"
      );
    }

    try {
      return await this.database.transaction(async (transaction) => {
        const locked = await transaction.query<OperationalTaskRecord>(
          `
            SELECT *
            FROM operational_tasks
            WHERE id = $1
            FOR UPDATE
          `,
          [taskId]
        );

        const existing = locked.rows[0];

        if (!existing) {
          throw new OperationsRepositoryError(
            "Operational task was not found.",
            "NOT_FOUND"
          );
        }

        if (
          existing.status === "COMPLETED" ||
          existing.status === "CANCELLED"
        ) {
          throw new OperationsRepositoryError(
            "Completed or cancelled tasks cannot be modified.",
            "CONFLICT"
          );
        }

        const nextStatus = input.status ?? existing.status;

        if (
          existing.status === "PENDING" &&
          nextStatus === "COMPLETED"
        ) {
          throw new OperationsRepositoryError(
            "A pending task must enter IN_PROGRESS before completion.",
            "CONFLICT"
          );
        }

        if (
          existing.requires_human_approval &&
          (nextStatus === "IN_PROGRESS" || nextStatus === "COMPLETED")
        ) {
          const approval = await transaction.query<{
            status: string;
            risk_level: string;
          }>(
            `
              SELECT status, risk_level
              FROM approval_requests
              WHERE request_id = $1
              LIMIT 1
            `,
            [existing.approval_request_id]
          );

          if (
            approval.rows[0]?.status !== "APPROVED" ||
            approval.rows[0]?.risk_level === "CRITICAL"
          ) {
            throw new OperationsRepositoryError(
              "A valid non-critical approval is required before this task can proceed.",
              "CONFLICT"
            );
          }
        }

        if (
          existing.status === "BLOCKED" &&
          nextStatus === "COMPLETED"
        ) {
          throw new OperationsRepositoryError(
            "A blocked task must be unblocked before completion.",
            "CONFLICT"
          );
        }

        const result = await transaction.query<OperationalTaskRecord>(
          `
            UPDATE operational_tasks
            SET
              status = $2,
              assigned_to = $3,
              priority = $4,
              description = $5,
              due_at = $6,
              completed_at = CASE
                WHEN $2 = 'COMPLETED' THEN NOW()
                ELSE completed_at
              END,
              updated_at = NOW()
            WHERE id = $1
            RETURNING *
          `,
          [
            taskId,
            nextStatus,
            input.assignedTo === undefined
              ? existing.assigned_to
              : input.assignedTo,
            input.priority ?? existing.priority,
            input.description === undefined
              ? existing.description
              : input.description,
            input.dueAt === undefined
              ? existing.due_at
              : input.dueAt
          ]
        );

        const updated = result.rows[0];

        if (!updated) {
          throw new OperationsRepositoryError(
            "Task update did not return a record.",
            "DATABASE_ERROR"
          );
        }

        // actorId and reason are intentionally required at the service
        // boundary. Durable audit recording must be performed by the
        // orchestration service in the same transaction in production.
        void actorId;
        void reason;

        return updated;
      });
    } catch (error) {
      if (error instanceof OperationsRepositoryError) {
        throw error;
      }

      throw new OperationsRepositoryError(
        "Unable to update operational task.",
        "DATABASE_ERROR"
      );
    }
  }

  async listOverdue(
    limit = DEFAULT_LIMIT
  ): Promise<OperationalTaskRecord[]> {
    const safeLimit = validatePage(limit, DEFAULT_LIMIT, MAX_LIMIT);

    try {
      const result = await this.database.query<OperationalTaskRecord>(
        `
          SELECT *
          FROM operational_tasks
          WHERE due_at IS NOT NULL
            AND due_at < NOW()
            AND status IN ('PENDING', 'IN_PROGRESS', 'BLOCKED')
          ORDER BY due_at ASC
          LIMIT $1
        `,
        [safeLimit]
      );

      return result.rows;
    } catch {
      throw new OperationsRepositoryError(
        "Unable to retrieve overdue tasks.",
        "DATABASE_ERROR"
      );
    }
  }

  async countByStatus(): Promise<
    Record<OperationalTaskStatus, number>
  > {
    try {
      const result = await this.database.query<{
        status: OperationalTaskStatus;
        count: string;
      }>(
        `
          SELECT status, COUNT(*)::text AS count
          FROM operational_tasks
          GROUP BY status
        `
      );

      const summary: Record<OperationalTaskStatus, number> = {
        PENDING: 0,
        IN_PROGRESS: 0,
        BLOCKED: 0,
        COMPLETED: 0,
        CANCELLED: 0
      };

      for (const row of result.rows) {
        summary[row.status] = Number(row.count);
      }

      return summary;
    } catch {
      throw new OperationsRepositoryError(
        "Unable to calculate task status counts.",
        "DATABASE_ERROR"
      );
    }
  }
}
