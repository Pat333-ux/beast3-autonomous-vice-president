
import { createHash, randomUUID } from "node:crypto";

export type ProgramStatus =
  | "PLANNED"
  | "ACTIVE"
  | "PAUSED"
  | "UNDER_REVIEW"
  | "COMPLETED"
  | "CLOSED";

export interface ProgramRegistryEntry {
  id: string;
  programCode: string;
  name: string;
  description: string;
  department: string;
  status: ProgramStatus;
  directorId?: string;
  objectives: string[];
  startDate?: string;
  endDate?: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface RegisterProgramInput {
  programCode: string;
  name: string;
  description: string;
  department: string;
  objectives?: string[];
  directorId?: string;
  startDate?: string;
  endDate?: string;
}

export interface RegistryAuthorization {
  actorId: string;
  reference: string;
  verified: boolean;
  humanApprovalVerified: boolean;
}

export interface RegistryEvent {
  id: string;
  programId: string;
  action: string;
  actorId: string;
  timestamp: string;
  previousHash: string;
  hash: string;
}

export class ProgramRegistry {
  private readonly programs = new Map<string, ProgramRegistryEntry>();
  private readonly events: RegistryEvent[] = [];
  private readonly codes = new Map<string, string>();

  private readonly genesisHash = "PROGRAM_REGISTRY_GENESIS";
  private lastHash = this.genesisHash;

  register(
    input: RegisterProgramInput,
    authorization: RegistryAuthorization
  ): ProgramRegistryEntry {
    this.validateAuthorization(authorization);
    this.validateInput(input);

    const code = input.programCode.trim().toUpperCase();

    if (this.codes.has(code)) {
      throw new Error(`Program code already exists: ${code}`);
    }

    const now = new Date().toISOString();

    const entry: ProgramRegistryEntry = {
      id: randomUUID(),
      programCode: code,
      name: input.name.trim(),
      description: input.description.trim(),
      department: input.department.trim(),
      status: "PLANNED",
      directorId: input.directorId,
      objectives: [...(input.objectives ?? [])],
      startDate: input.startDate,
      endDate: input.endDate,
      createdAt: now,
      updatedAt: now,
      version: 1
    };

    this.programs.set(entry.id, entry);
    this.codes.set(code, entry.id);

    this.recordEvent(
      entry.id,
      "PROGRAM_REGISTERED",
      authorization.actorId
    );

    return this.clone(entry);
  }

  getById(programId: string): ProgramRegistryEntry | undefined {
    const program = this.programs.get(programId);
    return program ? this.clone(program) : undefined;
  }

  getByCode(programCode: string): ProgramRegistryEntry | undefined {
    const id = this.codes.get(programCode.trim().toUpperCase());
    return id ? this.getById(id) : undefined;
  }

  list(
    filters: {
      status?: ProgramStatus;
      department?: string;
    } = {}
  ): ProgramRegistryEntry[] {
    return [...this.programs.values()]
      .filter(program =>
        !filters.status || program.status === filters.status
      )
      .filter(program =>
        !filters.department ||
        program.department.toLowerCase() ===
          filters.department.toLowerCase()
      )
      .map(program => this.clone(program));
  }

  updateStatus(
    programId: string,
    status: ProgramStatus,
    authorization: RegistryAuthorization
  ): ProgramRegistryEntry {
    this.validateAuthorization(authorization);

    const program = this.requireProgram(programId);

    if (program.status === "CLOSED" || program.status === "COMPLETED") {
      throw new Error(
        "Completed or closed programs cannot be reopened through this operation."
      );
    }

    program.status = status;
    program.updatedAt = new Date().toISOString();
    program.version += 1;

    this.recordEvent(
      programId,
      `STATUS_CHANGED_TO_${status}`,
      authorization.actorId
    );

    return this.clone(program);
  }

  updateObjectives(
    programId: string,
    objectives: string[],
    authorization: RegistryAuthorization
  ): ProgramRegistryEntry {
    this.validateAuthorization(authorization);

    if (!Array.isArray(objectives) || objectives.length === 0) {
      throw new Error("At least one program objective is required.");
    }

    const program = this.requireProgram(programId);

    program.objectives = objectives.map(objective => {
      const value = objective.trim();

      if (!value) {
        throw new Error("Objectives cannot contain empty values.");
      }

      return value;
    });

    program.updatedAt = new Date().toISOString();
    program.version += 1;

    this.recordEvent(
      programId,
      "OBJECTIVES_UPDATED",
      authorization.actorId
    );

    return this.clone(program);
  }

  getEvents(programId: string): RegistryEvent[] {
    return this.events
      .filter(event => event.programId === programId)
      .map(event => ({ ...event }));
  }

  verifyEventChain(): boolean {
    let expectedPreviousHash = this.genesisHash;

    for (const event of this.events) {
      if (event.previousHash !== expectedPreviousHash) {
        return false;
      }

      const expectedHash = this.calculateHash({
        id: event.id,
        programId: event.programId,
        action: event.action,
        actorId: event.actorId,
        timestamp: event.timestamp,
        previousHash: event.previousHash
      });

      if (event.hash !== expectedHash) {
        return false;
      }

      expectedPreviousHash = event.hash;
    }

    return expectedPreviousHash === this.lastHash;
  }

  private validateAuthorization(
    authorization: RegistryAuthorization
  ): void {
    if (
      !authorization ||
      !authorization.actorId.trim() ||
      !authorization.reference.trim() ||
      authorization.verified !== true ||
      authorization.humanApprovalVerified !== true
    ) {
      throw new Error(
        "Verified authorization and human approval are required."
      );
    }
  }

  private validateInput(input: RegisterProgramInput): void {
    if (
      !input.programCode?.trim() ||
      !input.name?.trim() ||
      !input.description?.trim() ||
      !input.department?.trim()
    ) {
      throw new Error("Required program registration fields are missing.");
    }

    if (
      input.startDate &&
      Number.isNaN(Date.parse(input.startDate))
    ) {
      throw new Error("Invalid program start date.");
    }

    if (
      input.endDate &&
      Number.isNaN(Date.parse(input.endDate))
    ) {
      throw new Error("Invalid program end date.");
    }

    if (
      input.startDate &&
      input.endDate &&
      Date.parse(input.endDate) < Date.parse(input.startDate)
    ) {
      throw new Error("Program end date cannot precede its start date.");
    }
  }

  private requireProgram(programId: string): ProgramRegistryEntry {
    const program = this.programs.get(programId);

    if (!program) {
      throw new Error(`Program not found: ${programId}`);
    }

    return program;
  }

  private recordEvent(
    programId: string,
    action: string,
    actorId: string
  ): void {
    const eventData = {
      id: randomUUID(),
      programId,
      action,
      actorId,
      timestamp: new Date().toISOString(),
      previousHash: this.lastHash
    };

    const event: RegistryEvent = {
      ...eventData,
      hash: this.calculateHash(eventData)
    };

    this.events.push(event);
    this.lastHash = event.hash;
  }

  private calculateHash(data: object): string {
    return createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");
  }

  private clone(
    program: ProgramRegistryEntry
  ): ProgramRegistryEntry {
    return {
      ...program,
      objectives: [...program.objectives]
    };
  }
}
