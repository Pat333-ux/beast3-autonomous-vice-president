
import {
  OperationsManager,
  OperationalTask,
  OperationalTaskStatus,
  CreateTaskRequest
} from "./operations-manager";

export interface OrchestratedTaskRequest extends CreateTaskRequest {
  dependencies?: string[];
}

export interface OrchestrationRecord {
  taskId: string;
  dependencies: string[];
  orchestrationStatus:
    | "BLOCKED"
    | "READY"
    | "STARTED"
    | "COMPLETED"
    | "FAILED";
  updatedAt: string;
}

export interface OrchestrationSummary {
  total: number;
  blocked: number;
  ready: number;
  started: number;
  completed: number;
  failed: number;
  generatedAt: string;
}

export class TaskOrchestrator {
  private readonly operations: OperationsManager;

  private readonly records = new Map<
    string,
    OrchestrationRecord
  >();

  constructor(operations: OperationsManager) {
    this.operations = operations;
  }

  registerTask(
    request: OrchestratedTaskRequest
  ): OperationalTask {
    if (this.records.has(request.taskId)) {
      throw new Error("Task is already registered for orchestration.");
    }

    const dependencies = [
      ...new Set(request.dependencies ?? [])
    ];

    if (dependencies.includes(request.taskId)) {
      throw new Error("A task cannot depend on itself.");
    }

    for (const dependencyId of dependencies) {
      if (!this.operations.getTask(dependencyId)) {
        throw new Error(
          `Dependency ${dependencyId} does not exist.`
        );
      }
    }

    const task = this.operations.createTask(request);

    const record: OrchestrationRecord = {
      taskId: task.taskId,
      dependencies,
      orchestrationStatus:
        dependencies.length > 0 ? "BLOCKED" : "READY",
      updatedAt: new Date().toISOString()
    };

    this.records.set(task.taskId, record);

    this.refreshReadiness();

    return task;
  }

  startTask(taskId: string): OperationalTask {
    const record = this.requireRecord(taskId);

    this.refreshReadiness();

    if (record.orchestrationStatus !== "READY") {
      throw new Error(
        "Task is not ready. Dependencies or approvals may be outstanding."
      );
    }

    const task = this.operations.getTask(taskId);

    if (!task) {
      throw new Error("Task not found.");
    }

    if (task.status === "REQUIRES_REVIEW") {
      throw new Error("Human approval is required before execution.");
    }

    if (task.status === "PENDING") {
      this.operations.updateTaskStatus(taskId, "ASSIGNED");
    }

    const updatedTask =
      this.operations.updateTaskStatus(taskId, "IN_PROGRESS");

    record.orchestrationStatus = "STARTED";
    record.updatedAt = new Date().toISOString();

    return updatedTask;
  }

  completeTask(taskId: string): OperationalTask {
    const record = this.requireRecord(taskId);

    if (record.orchestrationStatus !== "STARTED") {
      throw new Error("Only started tasks can be completed.");
    }

    const task = this.operations.updateTaskStatus(
      taskId,
      "COMPLETED"
    );

    record.orchestrationStatus = "COMPLETED";
    record.updatedAt = new Date().toISOString();

    this.refreshReadiness();

    return task;
  }

  failTask(taskId: string): OperationalTask {
    const record = this.requireRecord(taskId);

    if (record.orchestrationStatus !== "STARTED") {
      throw new Error("Only started tasks can be marked failed.");
    }

    const task = this.operations.updateTaskStatus(
      taskId,
      "FAILED"
    );

    record.orchestrationStatus = "FAILED";
    record.updatedAt = new Date().toISOString();

    this.refreshReadiness();

    return task;
  }

  getRecord(taskId: string): OrchestrationRecord | undefined {
    const record = this.records.get(taskId);

    return record
      ? {
          ...record,
          dependencies: [...record.dependencies]
        }
      : undefined;
  }

  listRecords(): OrchestrationRecord[] {
    return Array.from(this.records.values()).map(
      (record) => ({
        ...record,
        dependencies: [...record.dependencies]
      })
    );
  }

  getSummary(): OrchestrationSummary {
    const records = Array.from(this.records.values());

    const count = (status: OrchestrationRecord["orchestrationStatus"]) =>
      records.filter(
        (record) => record.orchestrationStatus === status
      ).length;

    return {
      total: records.length,
      blocked: count("BLOCKED"),
      ready: count("READY"),
      started: count("STARTED"),
      completed: count("COMPLETED"),
      failed: count("FAILED"),
      generatedAt: new Date().toISOString()
    };
  }

  private refreshReadiness(): void {
    for (const record of this.records.values()) {
      if (
        record.orchestrationStatus === "STARTED" ||
        record.orchestrationStatus === "COMPLETED" ||
        record.orchestrationStatus === "FAILED"
      ) {
        continue;
      }

      const task = this.operations.getTask(record.taskId);

      if (!task || task.status === "REQUIRES_REVIEW") {
        record.orchestrationStatus = "BLOCKED";
        record.updatedAt = new Date().toISOString();
        continue;
      }

      const dependenciesComplete = record.dependencies.every(
        (dependencyId) => {
          const dependency = this.records.get(dependencyId);

          return dependency?.orchestrationStatus === "COMPLETED";
        }
      );

      record.orchestrationStatus = dependenciesComplete
        ? "READY"
        : "BLOCKED";

      record.updatedAt = new Date().toISOString();
    }
  }

  private requireRecord(taskId: string): OrchestrationRecord {
    const record = this.records.get(taskId);

    if (!record) {
      throw new Error("Orchestration record not found.");
    }

    return record;
  }
}
