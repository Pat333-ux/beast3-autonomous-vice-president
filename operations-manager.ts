
export type OperationalTaskStatus =
  | "PENDING"
  | "ASSIGNED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED"
  | "REQUIRES_REVIEW";

export type OperationalTaskPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "URGENT";

export interface OperationalTask {
  taskId: string;
  title: string;
  description: string;
  department: string;
  assignedTo: string;
  priority: OperationalTaskPriority;
  status: OperationalTaskStatus;
  createdAt: string;
  updatedAt: string;
  dueAt?: string;
  requiresHumanApproval: boolean;
  metadata?: Record<string, string>;
}

export interface CreateTaskRequest {
  taskId: string;
  title: string;
  description: string;
  department: string;
  assignedTo: string;
  priority?: OperationalTaskPriority;
  dueAt?: string;
  requiresHumanApproval?: boolean;
  metadata?: Record<string, string>;
}

export interface OperationalSummary {
  totalTasks: number;
  pending: number;
  assigned: number;
  inProgress: number;
  completed: number;
  failed: number;
  cancelled: number;
  requiresReview: number;
  generatedAt: string;
}

export class OperationsManager {
  private readonly tasks = new Map<string, OperationalTask>();

  createTask(request: CreateTaskRequest): OperationalTask {
    if (
      !request.taskId?.trim() ||
      !request.title?.trim() ||
      !request.description?.trim() ||
      !request.department?.trim() ||
      !request.assignedTo?.trim()
    ) {
      throw new Error(
        "Task ID, title, description, department and assignee are required."
      );
    }

    if (this.tasks.has(request.taskId)) {
      throw new Error("A task with this ID already exists.");
    }

    if (
      request.dueAt &&
      !Number.isFinite(Date.parse(request.dueAt))
    ) {
      throw new Error("Task due date must be a valid date.");
    }

    const now = new Date().toISOString();

    const task: OperationalTask = {
      taskId: request.taskId,
      title: request.title,
      description: request.description,
      department: request.department,
      assignedTo: request.assignedTo,
      priority: request.priority ?? "NORMAL",
      status: request.requiresHumanApproval
        ? "REQUIRES_REVIEW"
        : "PENDING",
      createdAt: now,
      updatedAt: now,
      dueAt: request.dueAt,
      requiresHumanApproval:
        request.requiresHumanApproval ?? true,
      metadata: request.metadata
        ? { ...request.metadata }
        : undefined
    };

    this.tasks.set(task.taskId, task);

    return this.cloneTask(task);
  }

  getTask(taskId: string): OperationalTask | undefined {
    const task = this.tasks.get(taskId);

    return task ? this.cloneTask(task) : undefined;
  }

  listTasks(): OperationalTask[] {
    return Array.from(this.tasks.values()).map(
      (task) => this.cloneTask(task)
    );
  }

  updateTaskStatus(
    taskId: string,
    nextStatus: OperationalTaskStatus
  ): OperationalTask {
    const task = this.tasks.get(taskId);

    if (!task) {
      throw new Error("Task not found.");
    }

    const allowedTransitions: Record<
      OperationalTaskStatus,
      OperationalTaskStatus[]
    > = {
      PENDING: ["ASSIGNED", "CANCELLED", "REQUIRES_REVIEW"],
      ASSIGNED: ["IN_PROGRESS", "CANCELLED", "REQUIRES_REVIEW"],
      IN_PROGRESS: ["COMPLETED", "FAILED", "CANCELLED", "REQUIRES_REVIEW"],
      COMPLETED: [],
      FAILED: ["PENDING", "REQUIRES_REVIEW"],
      CANCELLED: [],
      REQUIRES_REVIEW: ["PENDING", "CANCELLED"]
    };

    if (!allowedTransitions[task.status].includes(nextStatus)) {
      throw new Error(
        `Task transition from ${task.status} to ${nextStatus} is not permitted.`
      );
    }

    if (
      task.requiresHumanApproval &&
      nextStatus === "IN_PROGRESS"
    ) {
      throw new Error(
        "Human approval must be verified before this task starts."
      );
    }

    task.status = nextStatus;
    task.updatedAt = new Date().toISOString();

    return this.cloneTask(task);
  }

  verifyHumanApproval(
    taskId: string,
    approvalVerified: boolean
  ): OperationalTask {
    const task = this.tasks.get(taskId);

    if (!task) {
      throw new Error("Task not found.");
    }

    if (approvalVerified !== true) {
      throw new Error("Verified human approval is required.");
    }

    if (task.status !== "REQUIRES_REVIEW") {
      throw new Error("Task is not awaiting human review.");
    }

    task.status = "PENDING";
    task.requiresHumanApproval = false;
    task.updatedAt = new Date().toISOString();

    return this.cloneTask(task);
  }

  getSummary(): OperationalSummary {
    const tasks = Array.from(this.tasks.values());

    return {
      totalTasks: tasks.length,
      pending: this.count(tasks, "PENDING"),
      assigned: this.count(tasks, "ASSIGNED"),
      inProgress: this.count(tasks, "IN_PROGRESS"),
      completed: this.count(tasks, "COMPLETED"),
      failed: this.count(tasks, "FAILED"),
      cancelled: this.count(tasks, "CANCELLED"),
      requiresReview: this.count(tasks, "REQUIRES_REVIEW"),
      generatedAt: new Date().toISOString()
    };
  }

  private count(
    tasks: OperationalTask[],
    status: OperationalTaskStatus
  ): number {
    return tasks.filter((task) => task.status === status).length;
  }

  private cloneTask(task: OperationalTask): OperationalTask {
    return {
      ...task,
      metadata: task.metadata
        ? { ...task.metadata }
        : undefined
    };
  }
}
