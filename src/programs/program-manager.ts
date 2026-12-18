
import { randomUUID } from "node:crypto";

export type ProgramStatus =
  | "PLANNED"
  | "ACTIVE"
  | "PAUSED"
  | "UNDER_REVIEW"
  | "COMPLETED"
  | "CANCELLED";

export type ProgramPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "CRITICAL";

export interface Program {
  programId: string;
  name: string;
  description: string;
  department: string;
  directorId: string;
  status: ProgramStatus;
  priority: ProgramPriority;
  startDate?: string;
  targetEndDate?: string;
  createdAt: string;
  updatedAt: string;
  objectives: string[];
  budgetReference?: string;
  authorizedBy?: string;
}

export interface CreateProgramRequest {
  name: string;
  description: string;
  department: string;
  directorId: string;
  priority: ProgramPriority;
  startDate?: string;
  targetEndDate?: string;
  objectives: string[];
  budgetReference?: string;
}

export interface ProgramUpdateRequest {
  name?: string;
  description?: string;
  department?: string;
  directorId?: string;
  priority?: ProgramPriority;
  startDate?: string;
  targetEndDate?: string;
  objectives?: string[];
  budgetReference?: string;
}

export interface ProgramEvent {
  eventId: string;
  programId: string;
  action:
    | "CREATED"
    | "UPDATED"
    | "ACTIVATED"
    | "PAUSED"
    | "REVIEW_REQUESTED"
    | "COMPLETED"
    | "CANCELLED";
  actorId: string;
  occurredAt: string;
  reason: string;
}

export interface ProgramAuthorization {
  actorId: string;
  authorizationReference: string;
  verified: boolean;
}

export class ProgramManager {
  private readonly programs = new Map<
    string,
    Program
  >();

  private readonly events: ProgramEvent[] = [];

  createProgram(
    request: CreateProgramRequest,
    actorId: string
  ): Program {
    this.validateCreateRequest(request);

    if (!actorId.trim()) {
      throw new Error(
        "Creating actor identity is required."
      );
    }

    const now = new Date().toISOString();

    const program: Program = {
      programId: randomUUID(),
      name: request.name.trim(),
      description: request.description.trim(),
      department: request.department.trim(),
      directorId: request.directorId.trim(),
      status: "PLANNED",
      priority: request.priority,
      startDate: request.startDate,
      targetEndDate: request.targetEndDate,
      createdAt: now,
      updatedAt: now,
      objectives: [...request.objectives],
      budgetReference: request.budgetReference
    };

    this.programs.set(
      program.programId,
      program
    );

    this.recordEvent(
      program.programId,
      "CREATED",
      actorId,
      "Program record created."
    );

    return structuredClone(program);
  }

  updateProgram(
    programId: string,
    request: ProgramUpdateRequest,
    actorId: string,
    reason: string
  ): Program {
    const program = this.requireProgram(programId);

    if (
      !actorId.trim() ||
      !reason.trim()
    ) {
      throw new Error(
        "Actor identity and update reason are required."
      );
    }

    if (
      request.name !== undefined &&
      !request.name.trim()
    ) {
      throw new Error("Program name cannot be empty.");
    }

    if (
      request.startDate &&
      Number.isNaN(Date.parse(request.startDate))
    ) {
      throw new Error("Invalid program start date.");
    }

    if (
      request.targetEndDate &&
      Number.isNaN(Date.parse(request.targetEndDate))
    ) {
      throw new Error("Invalid target end date.");
    }

    Object.assign(program, request, {
      updatedAt: new Date().toISOString()
    });

    this.recordEvent(
      programId,
      "UPDATED",
      actorId,
      reason
    );

    return structuredClone(program);
  }

  activateProgram(
    programId: string,
    authorization: ProgramAuthorization
  ): Program {
    const program = this.requireProgram(programId);

    this.requireAuthorization(authorization);

    if (program.status !== "PLANNED") {
      throw new Error(
        "Only planned programs can be activated."
      );
    }

    program.status = "ACTIVE";
    program.authorizedBy = authorization.actorId;
    program.updatedAt = new Date().toISOString();

    this.recordEvent(
      programId,
      "ACTIVATED",
      authorization.actorId,
      "Program activation authorized."
    );

    return structuredClone(program);
  }

  pauseProgram(
    programId: string,
    authorization: ProgramAuthorization,
    reason: string
  ): Program {
    const program = this.requireProgram(programId);

    this.requireAuthorization(authorization);

    if (program.status !== "ACTIVE") {
      throw new Error(
        "Only active programs can be paused."
      );
    }

    if (!reason.trim()) {
      throw new Error(
        "Pause reason is required."
      );
    }

    program.status = "PAUSED";
    program.updatedAt = new Date().toISOString();

    this.recordEvent(
      programId,
      "PAUSED",
      authorization.actorId,
      reason
    );

    return structuredClone(program);
  }

  requestReview(
    programId: string,
    authorization: ProgramAuthorization,
    reason: string
  ): Program {
    const program = this.requireProgram(programId);

    this.requireAuthorization(authorization);

    if (!reason.trim()) {
      throw new Error(
        "Review reason is required."
      );
    }

    program.status = "UNDER_REVIEW";
    program.updatedAt = new Date().toISOString();

    this.recordEvent(
      programId,
      "REVIEW_REQUESTED",
      authorization.actorId,
      reason
    );

    return structuredClone(program);
  }

  completeProgram(
    programId: string,
    authorization: ProgramAuthorization,
    reason: string
  ): Program {
    const program = this.requireProgram(programId);

    this.requireAuthorization(authorization);

    if (
      program.status !== "ACTIVE" &&
      program.status !== "UNDER_REVIEW" &&
      program.status !== "PAUSED"
    ) {
      throw new Error(
        "Program cannot be completed from its current status."
      );
    }

    if (!reason.trim()) {
      throw new Error(
        "Completion reason is required."
      );
    }

    program.status = "COMPLETED";
    program.updatedAt = new Date().toISOString();

    this.recordEvent(
      programId,
      "COMPLETED",
      authorization.actorId,
      reason
    );

    return structuredClone(program);
  }

  cancelProgram(
    programId: string,
    authorization: ProgramAuthorization,
    reason: string
  ): Program {
    const program = this.requireProgram(programId);

    this.requireAuthorization(authorization);

    if (
      program.status === "COMPLETED" ||
      program.status === "CANCELLED"
    ) {
      throw new Error(
        "Completed or cancelled programs cannot be cancelled again."
      );
    }

    if (!reason.trim()) {
      throw new Error(
        "Cancellation reason is required."
      );
    }

    program.status = "CANCELLED";
    program.updatedAt = new Date().toISOString();

    this.recordEvent(
      programId,
      "CANCELLED",
      authorization.actorId,
      reason
    );

    return structuredClone(program);
  }

  getProgram(
    programId: string
  ): Program | undefined {
    const program = this.programs.get(programId);

    return program
      ? structuredClone(program)
      : undefined;
  }

  getPrograms(): Program[] {
    return Array.from(
      this.programs.values()
    ).map((program) =>
      structuredClone(program)
    );
  }

  getProgramsByDepartment(
    department: string
  ): Program[] {
    return this.getPrograms().filter(
      (program) =>
        program.department.toLowerCase() ===
        department.toLowerCase()
    );
  }

  getProgramsByStatus(
    status: ProgramStatus
  ): Program[] {
    return this.getPrograms().filter(
      (program) => program.status === status
    );
  }

  getProgramEvents(
    programId: string
  ): ProgramEvent[] {
    return this.events
      .filter((event) => event.programId === programId)
      .map((event) => structuredClone(event));
  }

  getSummary(): {
    total: number;
    active: number;
    planned: number;
    paused: number;
    underReview: number;
    completed: number;
    cancelled: number;
  } {
    const programs = Array.from(
      this.programs.values()
    );

    return {
      total: programs.length,
      active: this.count(programs, "ACTIVE"),
      planned: this.count(programs, "PLANNED"),
      paused: this.count(programs, "PAUSED"),
      underReview: this.count(
        programs,
        "UNDER_REVIEW"
      ),
      completed: this.count(programs, "COMPLETED"),
      cancelled: this.count(programs, "CANCELLED")
    };
  }

  private count(
    programs: Program[],
    status: ProgramStatus
  ): number {
    return programs.filter(
      (program) => program.status === status
    ).length;
  }

  private requireProgram(
    programId: string
  ): Program {
    const program = this.programs.get(programId);

    if (!program) {
      throw new Error(
        `Program not found: ${programId}`
      );
    }

    return program;
  }

  private requireAuthorization(
    authorization: ProgramAuthorization
  ): void {
    if (
      !authorization.actorId.trim() ||
      !authorization.authorizationReference.trim() ||
      authorization.verified !== true
    ) {
      throw new Error(
        "Verified program authorization is required."
      );
    }
  }

  private validateCreateRequest(
    request: CreateProgramRequest
  ): void {
    if (
      !request.name.trim() ||
      !request.description.trim() ||
      !request.department.trim() ||
      !request.directorId.trim()
    ) {
      throw new Error(
        "Program name, description, department, and director are required."
      );
    }

    if (
      request.startDate &&
      Number.isNaN(Date.parse(request.startDate))
    ) {
      throw new Error("Invalid start date.");
    }

    if (
      request.targetEndDate &&
      Number.isNaN(Date.parse(request.targetEndDate))
    ) {
      throw new Error("Invalid target end date.");
    }

    if (
      request.startDate &&
      request.targetEndDate &&
      Date.parse(request.targetEndDate) <
        Date.parse(request.startDate)
    ) {
      throw new Error(
        "Target end date cannot precede start date."
      );
    }

    if (
      !Array.isArray(request.objectives) ||
      request.objectives.length === 0 ||
      request.objectives.some(
        (objective) => !objective.trim()
      )
    ) {
      throw new Error(
        "At least one valid program objective is required."
      );
    }
  }

  private recordEvent(
    programId: string,
    action: ProgramEvent["action"],
    actorId: string,
    reason: string
  ): void {
    this.events.push({
      eventId: randomUUID(),
      programId,
      action,
      actorId,
      occurredAt: new Date().toISOString(),
      reason
    });
  }
}
