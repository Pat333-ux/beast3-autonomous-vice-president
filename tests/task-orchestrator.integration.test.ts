```ts
import { describe, expect, it } from "vitest";

import { OperationsManager } from "../operations-manager.js";
import { TaskOrchestrator } from "../task-orchestrator.js";
import type { OrchestratedTaskRequest } from "../task-orchestrator.js";

function createRequest(
  taskId: string,
  overrides: Partial<OrchestratedTaskRequest> = {}
): OrchestratedTaskRequest {
  return {
    taskId,
    title: `Task ${taskId}`,
    description: `Description for ${taskId}`,
    department: "EXECUTIVE_OPERATIONS",
    assignedTo: "executive-test-user",
    priority: "NORMAL",
    requiresHumanApproval: false,
    ...overrides
  };
}

function createSystem() {
  const operations = new OperationsManager();
  const orchestrator = new TaskOrchestrator(operations);

  return { operations, orchestrator };
}

describe("TaskOrchestrator integration", () => {
  it("registers a task without dependencies as READY", () => {
    const { orchestrator } = createSystem();

    const task = orchestrator.registerTask(
      createRequest("TASK-001")
    );

    expect(task.taskId).toBe("TASK-001");
    expect(task.status).toBe("PENDING");

    expect(orchestrator.getRecord("TASK-001")).toMatchObject({
      taskId: "TASK-001",
      dependencies: [],
      orchestrationStatus: "READY"
    });
  });

  it("registers a task with dependencies as BLOCKED", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    orchestrator.registerTask(
      createRequest("TASK-002", {
        dependencies: ["TASK-001"]
      })
    );

    expect(
      orchestrator.getRecord("TASK-002")?.orchestrationStatus
    ).toBe("BLOCKED");
  });

  it("rejects duplicate orchestration registration", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    expect(() =>
      orchestrator.registerTask(createRequest("TASK-001"))
    ).toThrow(
      "Task is already registered for orchestration."
    );
  });

  it("rejects a task that depends on itself", () => {
    const { orchestrator } = createSystem();

    expect(() =>
      orchestrator.registerTask(
        createRequest("TASK-001", {
          dependencies: ["TASK-001"]
        })
      )
    ).toThrow("A task cannot depend on itself.");
  });

  it("rejects a dependency that does not exist", () => {
    const { orchestrator } = createSystem();

    expect(() =>
      orchestrator.registerTask(
        createRequest("TASK-002", {
          dependencies: ["TASK-MISSING"]
        })
      )
    ).toThrow(
      "Dependency TASK-MISSING does not exist."
    );
  });

  it("removes duplicate dependency IDs during registration", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    orchestrator.registerTask(
      createRequest("TASK-002", {
        dependencies: ["TASK-001", "TASK-001"]
      })
    );

    expect(
      orchestrator.getRecord("TASK-002")?.dependencies
    ).toEqual(["TASK-001"]);
  });

  it("starts a ready task and updates its operational status", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    const task = orchestrator.startTask("TASK-001");

    expect(task.status).toBe("IN_PROGRESS");
    expect(
      orchestrator.getRecord("TASK-001")?.orchestrationStatus
    ).toBe("STARTED");
  });

  it("rejects starting a task that is blocked by dependencies", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    orchestrator.registerTask(
      createRequest("TASK-002", {
        dependencies: ["TASK-001"]
      })
    );

    expect(() =>
      orchestrator.startTask("TASK-002")
    ).toThrow(
      "Task is not ready. Dependencies or approvals may be outstanding."
    );
  });

  it("requires human approval before starting a review task", () => {
    const { operations, orchestrator } = createSystem();

    orchestrator.registerTask(
      createRequest("TASK-001", {
        requiresHumanApproval: true
      })
    );

    expect(
      orchestrator.getRecord("TASK-001")?.orchestrationStatus
    ).toBe("BLOCKED");

    operations.verifyHumanApproval("TASK-001", true);

    expect(
      orchestrator.startTask("TASK-001").status
    ).toBe("IN_PROGRESS");
  });

  it("rejects starting a task that was not registered", () => {
    const { orchestrator } = createSystem();

    expect(() =>
      orchestrator.startTask("TASK-MISSING")
    ).toThrow("Orchestration record not found.");
  });

  it("completes a started task", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));
    orchestrator.startTask("TASK-001");

    const completed = orchestrator.completeTask("TASK-001");

    expect(completed.status).toBe("COMPLETED");
    expect(
      orchestrator.getRecord("TASK-001")?.orchestrationStatus
    ).toBe("COMPLETED");
  });

  it("unblocks a dependent task after its dependency completes", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    orchestrator.registerTask(
      createRequest("TASK-002", {
        dependencies: ["TASK-001"]
      })
    );

    orchestrator.startTask("TASK-001");
    orchestrator.completeTask("TASK-001");

    expect(
      orchestrator.getRecord("TASK-002")?.orchestrationStatus
    ).toBe("READY");
  });

  it("does not unblock a task when its dependency fails", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    orchestrator.registerTask(
      createRequest("TASK-002", {
        dependencies: ["TASK-001"]
      })
    );

    orchestrator.startTask("TASK-001");
    orchestrator.failTask("TASK-001");

    expect(
      orchestrator.getRecord("TASK-001")?.orchestrationStatus
    ).toBe("FAILED");

    expect(
      orchestrator.getRecord("TASK-002")?.orchestrationStatus
    ).toBe("BLOCKED");
  });

  it("rejects completing a task that has not started", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    expect(() =>
      orchestrator.completeTask("TASK-001")
    ).toThrow("Only started tasks can be completed.");
  });

  it("rejects failing a task that has not started", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    expect(() =>
      orchestrator.failTask("TASK-001")
    ).toThrow("Only started tasks can be marked failed.");
  });

  it("returns a summary of orchestration states", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    orchestrator.registerTask(
      createRequest("TASK-002", {
        dependencies: ["TASK-001"]
      })
    );

    orchestrator.startTask("TASK-001");
    orchestrator.completeTask("TASK-001");

    const summary = orchestrator.getSummary();

    expect(summary).toMatchObject({
      total: 2,
      blocked: 0,
      ready: 1,
      started: 0,
      completed: 1,
      failed: 0
    });

    expect(Number.isNaN(Date.parse(summary.generatedAt))).toBe(false);
  });

  it("returns defensive copies of orchestration records", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    const record = orchestrator.getRecord("TASK-001");
    record?.dependencies.push("UNAUTHORIZED-DEPENDENCY");

    expect(
      orchestrator.getRecord("TASK-001")?.dependencies
    ).toEqual([]);
  });

  it("returns defensive copies when listing orchestration records", () => {
    const { orchestrator } = createSystem();

    orchestrator.registerTask(createRequest("TASK-001"));

    const records = orchestrator.listRecords();
    records[0].dependencies.push("UNAUTHORIZED-DEPENDENCY");

    expect(
      orchestrator.listRecords()[0].dependencies
    ).toEqual([]);
  });

  it("rejects an invalid operational task during registration", () => {
    const { orchestrator } = createSystem();

    expect(() =>
      orchestrator.registerTask(
        createRequest("TASK-001", {
          title: " "
        })
      )
    ).toThrow(
      "Task ID, title, description, department and assignee are required."
    );
  });
});
```
