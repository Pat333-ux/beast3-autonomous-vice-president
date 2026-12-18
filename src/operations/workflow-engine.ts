import { randomUUID } from "node:crypto";

export type WorkflowStatus =
  | "PENDING"
  | "RUNNING"
  | "WAITING_FOR_APPROVAL"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";

export type WorkflowStepStatus =
  | "PENDING"
  | "RUNNING"
  | "WAITING_FOR_APPROVAL"
  | "COMPLETED"
  | "FAILED"
  | "SKIPPED";

export interface WorkflowStep {
  id: string;
  name: string;
  description: string;
  dependencies: string[];
  requiresHumanApproval: boolean;
  execute: () => Promise<void>;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  description: string;
  steps: WorkflowStep[];
}

export interface WorkflowStepRecord {
  stepId: string;
  status: WorkflowStepStatus;
  startedAt?: string;
  completedAt?: string;
  error?: string;
}

export interface WorkflowRecord {
  id: string;
  definitionId: string;
  name: string;
  status: WorkflowStatus;
  steps: WorkflowStepRecord[];
  createdAt: string;
  updatedAt: string;
  error?: string;
}

export interface WorkflowApproval {
  workflowId: string;
  stepId: string;
  approvedBy: string;
  authorizationReference: string;
}

export class WorkflowEngine {
  private definitions = new Map<string, WorkflowDefinition>();
  private records = new Map<string, WorkflowRecord>();
  private approvals = new Map<string, WorkflowApproval>();

  registerWorkflow(definition: WorkflowDefinition): void {
    if (!definition.id || !definition.name) {
      throw new Error("Workflow ID and name are required.");
    }

    if (this.definitions.has(definition.id)) {
      throw new Error(
        `Workflow definition already exists: ${definition.id}`
      );
    }

    this.validateDefinition(definition);
    this.definitions.set(definition.id, definition);
  }

  private validateDefinition(definition: WorkflowDefinition): void {
    const stepIds = new Set<string>();

    for (const step of definition.steps) {
      if (!step.id || !step.name || typeof step.execute !== "function") {
        throw new Error("Every workflow step needs an ID, name and executor.");
      }

      if (stepIds.has(step.id)) {
        throw new Error(`Duplicate workflow step: ${step.id}`);
      }

      stepIds.add(step.id);
    }

    for (const step of definition.steps) {
      for (const dependency of step.dependencies) {
        if (!stepIds.has(dependency)) {
          throw new Error(
            `Unknown dependency ${dependency} in step ${step.id}`
          );
        }

        if (dependency === step.id) {
          throw new Error(`Step cannot depend on itself: ${step.id}`);
        }
      }
    }

    this.assertNoDependencyCycles(definition.steps);
  }

  private assertNoDependencyCycles(steps: WorkflowStep[]): void {
    const stepMap = new Map(steps.map((step) => [step.id, step]));
    const visiting = new Set<string>();
    const visited = new Set<string>();

    const visit = (stepId: string): void => {
      if (visiting.has(stepId)) {
        throw new Error(`Workflow dependency cycle detected at ${stepId}`);
      }

      if (visited.has(stepId)) {
        return;
      }

      visiting.add(stepId);

      const step = stepMap.get(stepId);

      if (!step) {
        throw new Error(`Workflow step not found: ${stepId}`);
      }

      for (const dependency of step.dependencies) {
        visit(dependency);
      }

      visiting.delete(stepId);
      visited.add(stepId);
    };

    for (const step of steps) {
      visit(step.id);
    }
  }

  createWorkflow(definitionId: string): WorkflowRecord {
    const definition = this.definitions.get(definitionId);

    if (!definition) {
      throw new Error(`Workflow definition not found: ${definitionId}`);
    }

    const now = new Date().toISOString();

    const record: WorkflowRecord = {
      id: randomUUID(),
      definitionId,
      name: definition.name,
      status: "PENDING",
      steps: definition.steps.map((step) => ({
        stepId: step.id,
        status: "PENDING"
      })),
      createdAt: now,
      updatedAt: now
    };

    this.records.set(record.id, record);

    return structuredClone(record);
  }

  recordApproval(approval: WorkflowApproval): void {
    const workflow = this.records.get(approval.workflowId);
    const definition = workflow
      ? this.definitions.get(workflow.definitionId)
      : undefined;

    const step = definition?.steps.find(
      (candidate) => candidate.id === approval.stepId
    );

    if (!workflow || !step) {
      throw new Error("Workflow or approval step not found.");
    }

    if (!step.requiresHumanApproval) {
      throw new Error("This workflow step does not require human approval.");
    }

    if (!approval.approvedBy || !approval.authorizationReference) {
      throw new Error("Verified approver and authorization reference required.");
    }

    const key = `${approval.workflowId}:${approval.stepId}`;
    this.approvals.set(key, approval);
    this.updateTimestamp(workflow);
  }

  async runWorkflow(workflowId: string): Promise<WorkflowRecord> {
    const record = this.records.get(workflowId);

    if (!record) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }

    if (
      record.status === "COMPLETED" ||
      record.status === "CANCELLED" ||
      record.status === "FAILED"
    ) {
      throw new Error(`Workflow cannot run from status ${record.status}.`);
    }

    const definition = this.definitions.get(record.definitionId);

    if (!definition) {
      throw new Error("Workflow definition is unavailable.");
    }

    record.status = "RUNNING";
    this.updateTimestamp(record);

    for (const step of definition.steps) {
      const stepRecord = record.steps.find(
        (item) => item.stepId === step.id
      );

      if (!stepRecord || stepRecord.status === "COMPLETED") {
        continue;
      }

      const dependenciesComplete = step.dependencies.every(
        (dependencyId) =>
          record.steps.find((item) => item.stepId === dependencyId)
            ?.status === "COMPLETED"
      );

      if (!dependenciesComplete) {
        continue;
      }

      if (step.requiresHumanApproval) {
        const approvalKey = `${workflowId}:${step.id}`;

        if (!this.approvals.has(approvalKey)) {
          stepRecord.status = "WAITING_FOR_APPROVAL";
          record.status = "WAITING_FOR_APPROVAL";
          this.updateTimestamp(record);
          return structuredClone(record);
        }
      }

      try {
        stepRecord.status = "RUNNING";
        stepRecord.startedAt = new Date().toISOString();
        this.updateTimestamp(record);

        await step.execute();

        stepRecord.status = "COMPLETED";
        stepRecord.completedAt = new Date().toISOString();
        stepRecord.error = undefined;
        this.updateTimestamp(record);
      } catch (error) {
        stepRecord.status = "FAILED";
        stepRecord.error =
          error instanceof Error ? error.message : "Unknown execution error";

        record.status = "FAILED";
        record.error = stepRecord.error;
        this.updateTimestamp(record);

        return structuredClone(record);
      }
    }

    const allComplete = record.steps.every(
      (step) => step.status === "COMPLETED"
    );

    record.status = allComplete ? "COMPLETED" : "PENDING";
    this.updateTimestamp(record);

    return structuredClone(record);
  }

  cancelWorkflow(workflowId: string): WorkflowRecord {
    const record = this.records.get(workflowId);

    if (!record) {
      throw new Error(`Workflow not found: ${workflowId}`);
    }

    if (record.status === "COMPLETED") {
      throw new Error("Completed workflows cannot be cancelled.");
    }

    record.status = "CANCELLED";
    this.updateTimestamp(record);

    return structuredClone(record);
  }

  getWorkflow(workflowId: string): WorkflowRecord | undefined {
    const record = this.records.get(workflowId);
    return record ? structuredClone(record) : undefined;
  }

  listWorkflows(): WorkflowRecord[] {
    return Array.from(this.records.values()).map((record) =>
      structuredClone(record)
    );
  }

  private updateTimestamp(record: WorkflowRecord): void {
    record.updatedAt = new Date().toISOString();
  }
}
