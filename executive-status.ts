
export type ExecutiveOperationalStatus =
  | "INITIALIZING"
  | "ACTIVE"
  | "LIMITED"
  | "MONITOR_ONLY"
  | "SUSPENDED"
  | "UNAVAILABLE"
  | "RECOVERY";

export type ExecutiveHealthLevel =
  | "HEALTHY"
  | "DEGRADED"
  | "CRITICAL"
  | "UNKNOWN";

export interface ExecutiveStatusRecord {
  status: ExecutiveOperationalStatus;
  health: ExecutiveHealthLevel;
  reason: string;
  changedAt: string;
  changedBy: string;
  restrictions: string[];
}

export interface ExecutiveStatusOptions {
  initialStatus?: ExecutiveOperationalStatus;
  initialHealth?: ExecutiveHealthLevel;
}

export class ExecutiveStatusManager {
  private current: ExecutiveStatusRecord;

  private readonly history: ExecutiveStatusRecord[] = [];

  private readonly allowedTransitions: Record<
    ExecutiveOperationalStatus,
    ExecutiveOperationalStatus[]
  > = {
    INITIALIZING: ["ACTIVE", "LIMITED", "MONITOR_ONLY", "SUSPENDED"],
    ACTIVE: ["LIMITED", "MONITOR_ONLY", "SUSPENDED", "UNAVAILABLE"],
    LIMITED: ["ACTIVE", "MONITOR_ONLY", "SUSPENDED", "UNAVAILABLE"],
    MONITOR_ONLY: ["ACTIVE", "LIMITED", "SUSPENDED", "UNAVAILABLE"],
    SUSPENDED: ["RECOVERY"],
    UNAVAILABLE: ["RECOVERY", "SUSPENDED"],
    RECOVERY: ["ACTIVE", "LIMITED", "MONITOR_ONLY", "SUSPENDED"]
  };

  constructor(options: ExecutiveStatusOptions = {}) {
    this.current = {
      status: options.initialStatus ?? "INITIALIZING",
      health: options.initialHealth ?? "UNKNOWN",
      reason: "Executive status initialized.",
      changedAt: new Date().toISOString(),
      changedBy: "SYSTEM_INITIALIZATION",
      restrictions: ["NO_AUTOMATIC_EXECUTION"]
    };

    this.history.push({ ...this.current });
  }

  getCurrentStatus(): ExecutiveStatusRecord {
    return {
      ...this.current,
      restrictions: [...this.current.restrictions]
    };
  }

  getHistory(): ExecutiveStatusRecord[] {
    return this.history.map((record) => ({
      ...record,
      restrictions: [...record.restrictions]
    }));
  }

  transition(
    nextStatus: ExecutiveOperationalStatus,
    reason: string,
    changedBy: string,
    restrictions: string[] = []
  ): ExecutiveStatusRecord {
    if (!reason.trim()) {
      throw new Error("A transition reason is required.");
    }

    if (!changedBy.trim()) {
      throw new Error("A responsible actor is required.");
    }

    const permitted =
      this.allowedTransitions[this.current.status];

    if (!permitted.includes(nextStatus)) {
      throw new Error(
        `Transition from ${this.current.status} to ${nextStatus} is not permitted.`
      );
    }

    const record: ExecutiveStatusRecord = {
      status: nextStatus,
      health: this.current.health,
      reason,
      changedAt: new Date().toISOString(),
      changedBy,
      restrictions: [...new Set(restrictions)]
    };

    this.current = record;
    this.history.push({ ...record });

    return this.getCurrentStatus();
  }

  updateHealth(
    health: ExecutiveHealthLevel,
    reason: string,
    changedBy: string
  ): ExecutiveStatusRecord {
    if (!reason.trim() || !changedBy.trim()) {
      throw new Error(
        "Health update requires a reason and responsible actor."
      );
    }

    const restrictions = new Set(this.current.restrictions);

    if (health === "CRITICAL") {
      restrictions.add("NO_AUTOMATIC_EXECUTION");
      restrictions.add("HUMAN_REVIEW_REQUIRED");
    }

    if (health === "DEGRADED") {
      restrictions.add("HUMAN_REVIEW_REQUIRED");
    }

    if (health === "HEALTHY") {
      restrictions.delete("HUMAN_REVIEW_REQUIRED");
    }

    const record: ExecutiveStatusRecord = {
      ...this.current,
      health,
      reason,
      changedAt: new Date().toISOString(),
      changedBy,
      restrictions: [...restrictions]
    };

    this.current = record;
    this.history.push({ ...record });

    return this.getCurrentStatus();
  }

  canProcessDelegatedOperations(): boolean {
    return (
      this.current.status === "ACTIVE" &&
      this.current.health === "HEALTHY" &&
      !this.current.restrictions.includes(
        "NO_AUTOMATIC_EXECUTION"
      ) &&
      !this.current.restrictions.includes(
        "HUMAN_REVIEW_REQUIRED"
      )
    );
  }

  requiresHumanReview(): boolean {
    return (
      this.current.status !== "ACTIVE" ||
      this.current.health !== "HEALTHY" ||
      this.current.restrictions.includes(
        "HUMAN_REVIEW_REQUIRED"
      )
    );
  }
}
