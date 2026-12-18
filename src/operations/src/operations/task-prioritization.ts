export type TaskPriority =
  | "CRITICAL"
  | "HIGH"
  | "NORMAL"
  | "LOW";

export type TaskRisk =
  | "CRITICAL"
  | "HIGH"
  | "MEDIUM"
  | "LOW";

export interface PrioritizationInput {
  taskId: string;
  title: string;
  description: string;
  deadline?: string;
  organizationalImpact: number;
  urgency: number;
  risk: TaskRisk;
  blocked: boolean;
  requiresHumanApproval: boolean;
  createdAt: string;
}

export interface PrioritizedTask {
  taskId: string;
  title: string;
  priority: TaskPriority;
  score: number;
  risk: TaskRisk;
  blocked: boolean;
  requiresHumanApproval: boolean;
  reasons: string[];
}

export class TaskPrioritization {
  prioritize(
    tasks: PrioritizationInput[]
  ): PrioritizedTask[] {
    const results = tasks.map((task) => this.evaluate(task));

    return results.sort((a, b) => {
      if (a.blocked !== b.blocked) {
        return a.blocked ? 1 : -1;
      }

      if (a.score !== b.score) {
        return b.score - a.score;
      }

      return a.taskId.localeCompare(b.taskId);
    });
  }

  evaluate(task: PrioritizationInput): PrioritizedTask {
    this.validate(task);

    const reasons: string[] = [];
    let score = 0;

    score += task.organizationalImpact * 10;
    score += task.urgency * 10;

    switch (task.risk) {
      case "CRITICAL":
        score += 40;
        reasons.push("Critical risk requires immediate review.");
        break;

      case "HIGH":
        score += 25;
        reasons.push("High risk increases review priority.");
        break;

      case "MEDIUM":
        score += 10;
        reasons.push("Medium risk included in priority assessment.");
        break;

      case "LOW":
        score += 0;
        break;
    }

    if (task.deadline) {
      const deadline = new Date(task.deadline);
      const remaining =
        deadline.getTime() - Date.now();

      if (remaining <= 0) {
        score += 50;
        reasons.push("Task deadline has passed.");
      } else if (remaining <= 24 * 60 * 60 * 1000) {
        score += 35;
        reasons.push("Task deadline is within 24 hours.");
      } else if (remaining <= 72 * 60 * 60 * 1000) {
        score += 20;
        reasons.push("Task deadline is within 72 hours.");
      }
    }

    if (task.blocked) {
      reasons.push("Task is blocked and cannot currently execute.");
    }

    if (task.requiresHumanApproval) {
      reasons.push("Human approval is required before execution.");
    }

    if (reasons.length === 0) {
      reasons.push("Priority determined by standard operational scoring.");
    }

    return {
      taskId: task.taskId,
      title: task.title,
      priority: this.toPriority(score),
      score,
      risk: task.risk,
      blocked: task.blocked,
      requiresHumanApproval: task.requiresHumanApproval,
      reasons
    };
  }

  private toPriority(score: number): TaskPriority {
    if (score >= 100) {
      return "CRITICAL";
    }

    if (score >= 70) {
      return "HIGH";
    }

    if (score >= 35) {
      return "NORMAL";
    }

    return "LOW";
  }

  private validate(task: PrioritizationInput): void {
    if (!task.taskId || !task.title) {
      throw new Error("Task ID and title are required.");
    }

    if (
      !Number.isFinite(task.organizationalImpact) ||
      task.organizationalImpact < 0 ||
      task.organizationalImpact > 10
    ) {
      throw new Error(
        "Organizational impact must be between 0 and 10."
      );
    }

    if (
      !Number.isFinite(task.urgency) ||
      task.urgency < 0 ||
      task.urgency > 10
    ) {
      throw new Error("Urgency must be between 0 and 10.");
    }

    if (task.deadline && Number.isNaN(Date.parse(task.deadline))) {
      throw new Error("Task deadline must be a valid date.");
    }

    if (Number.isNaN(Date.parse(task.createdAt))) {
      throw new Error("Task creation date must be valid.");
    }
  }
}
