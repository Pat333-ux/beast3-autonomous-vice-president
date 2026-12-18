import { randomUUID } from "node:crypto";

export type ScheduleStatus =
  | "ACTIVE"
  | "PAUSED"
  | "COMPLETED"
  | "CANCELLED";

export type ScheduleFrequency =
  | "ONCE"
  | "HOURLY"
  | "DAILY"
  | "WEEKLY"
  | "MONTHLY";

export interface ScheduledOperation {
  id: string;
  name: string;
  description: string;
  frequency: ScheduleFrequency;
  scheduledAt: string;
  nextRunAt: string;
  status: ScheduleStatus;
  requiresHumanApproval: boolean;
  createdAt: string;
  lastRunAt?: string;
  executionCount: number;
}

export interface ScheduleExecutionResult {
  operationId: string;
  executed: boolean;
  reason: string;
  executedAt: string;
}

export class ScheduledOperations {
  private schedules = new Map<string, ScheduledOperation>();

  createSchedule(
    input: Omit<
      ScheduledOperation,
      | "id"
      | "status"
      | "createdAt"
      | "executionCount"
      | "nextRunAt"
    >
  ): ScheduledOperation {
    const scheduledDate = new Date(input.scheduledAt);

    if (Number.isNaN(scheduledDate.getTime())) {
      throw new Error("A valid scheduled date is required.");
    }

    if (!input.name.trim()) {
      throw new Error("Operation name is required.");
    }

    const record: ScheduledOperation = {
      ...input,
      id: randomUUID(),
      nextRunAt: scheduledDate.toISOString(),
      status: "ACTIVE",
      createdAt: new Date().toISOString(),
      executionCount: 0
    };

    this.schedules.set(record.id, record);

    return structuredClone(record);
  }

  pauseSchedule(operationId: string): ScheduledOperation {
    const schedule = this.requireSchedule(operationId);

    if (schedule.status !== "ACTIVE") {
      throw new Error("Only active schedules can be paused.");
    }

    schedule.status = "PAUSED";

    return structuredClone(schedule);
  }

  resumeSchedule(operationId: string): ScheduledOperation {
    const schedule = this.requireSchedule(operationId);

    if (schedule.status !== "PAUSED") {
      throw new Error("Only paused schedules can be resumed.");
    }

    schedule.status = "ACTIVE";

    return structuredClone(schedule);
  }

  cancelSchedule(operationId: string): ScheduledOperation {
    const schedule = this.requireSchedule(operationId);

    if (schedule.status === "COMPLETED") {
      throw new Error("Completed schedules cannot be cancelled.");
    }

    schedule.status = "CANCELLED";

    return structuredClone(schedule);
  }

  getDueOperations(
    referenceTime: Date = new Date()
  ): ScheduledOperation[] {
    return Array.from(this.schedules.values())
      .filter(
        (schedule) =>
          schedule.status === "ACTIVE" &&
          new Date(schedule.nextRunAt).getTime() <=
            referenceTime.getTime()
      )
      .map((schedule) => structuredClone(schedule));
  }

  recordExecution(
    operationId: string,
    executionSucceeded: boolean,
    referenceTime: Date = new Date()
  ): ScheduleExecutionResult {
    const schedule = this.requireSchedule(operationId);

    if (schedule.status !== "ACTIVE") {
      throw new Error("Schedule is not active.");
    }

    if (
      new Date(schedule.nextRunAt).getTime() >
      referenceTime.getTime()
    ) {
      throw new Error("Scheduled execution time has not arrived.");
    }

    if (schedule.requiresHumanApproval) {
      return {
        operationId,
        executed: false,
        reason: "Human approval must be verified before execution.",
        executedAt: referenceTime.toISOString()
      };
    }

    if (!executionSucceeded) {
      return {
        operationId,
        executed: false,
        reason: "Execution failed; schedule remains due for review.",
        executedAt: referenceTime.toISOString()
      };
    }

    schedule.lastRunAt = referenceTime.toISOString();
    schedule.executionCount += 1;

    if (schedule.frequency === "ONCE") {
      schedule.status = "COMPLETED";
    } else {
      schedule.nextRunAt = this.calculateNextRun(
        schedule.nextRunAt,
        schedule.frequency
      );
    }

    return {
      operationId,
      executed: true,
      reason: "Execution result recorded successfully.",
      executedAt: referenceTime.toISOString()
    };
  }

  listSchedules(): ScheduledOperation[] {
    return Array.from(this.schedules.values()).map((schedule) =>
      structuredClone(schedule)
    );
  }

  getSchedule(operationId: string): ScheduledOperation | undefined {
    const schedule = this.schedules.get(operationId);

    return schedule ? structuredClone(schedule) : undefined;
  }

  private calculateNextRun(
    previousRun: string,
    frequency: ScheduleFrequency
  ): string {
    const next = new Date(previousRun);

    switch (frequency) {
      case "HOURLY":
        next.setUTCHours(next.getUTCHours() + 1);
        break;

      case "DAILY":
        next.setUTCDate(next.getUTCDate() + 1);
        break;

      case "WEEKLY":
        next.setUTCDate(next.getUTCDate() + 7);
        break;

      case "MONTHLY": {
        const originalDay = next.getUTCDate();
        next.setUTCDate(1);
        next.setUTCMonth(next.getUTCMonth() + 1);

        const lastDayOfMonth = new Date(
          Date.UTC(
            next.getUTCFullYear(),
            next.getUTCMonth() + 1,
            0
          )
        ).getUTCDate();

        next.setUTCDate(Math.min(originalDay, lastDayOfMonth));
        break;
      }

      default:
        throw new Error("Unsupported recurring schedule frequency.");
    }

    return next.toISOString();
  }

  private requireSchedule(operationId: string): ScheduledOperation {
    const schedule = this.schedules.get(operationId);

    if (!schedule) {
      throw new Error(`Scheduled operation not found: ${operationId}`);
    }

    return schedule;
  }
}
