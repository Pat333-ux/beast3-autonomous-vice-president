
import {
  DefectRecord,
  DefectValidationResult,
} from "./defect-types";

import { validateDefectRecord } from "./defect-validator";
import { DefectRepository } from "../database/defect-repository";

export class DefectServiceError extends Error {
  constructor(
    message: string,
    public readonly code: string
  ) {
    super(message);
    this.name = "DefectServiceError";
  }
}

export interface DefectServiceOptions {
  repository: DefectRepository;
}

export class DefectService {
  private readonly repository: DefectRepository;

  constructor(options: DefectServiceOptions) {
    this.repository = options.repository;
  }

  async create(record: DefectRecord): Promise<DefectRecord> {
    this.validateOrThrow(record);

    const existing = await this.repository.getById(record.id);

    if (existing) {
      throw new DefectServiceError(
        `Defect record ${record.id} already exists.`,
        "DEFECT_ALREADY_EXISTS"
      );
    }

    return this.repository.create(record);
  }

  async getById(id: string): Promise<DefectRecord | null> {
    this.validateId(id);

    return this.repository.getById(id);
  }

  async list(): Promise<DefectRecord[]> {
    return this.repository.list();
  }

  async update(
    id: string,
    changes: Partial<Omit<DefectRecord, "id">>
  ): Promise<DefectRecord | null> {
    this.validateId(id);

    const existing = await this.repository.getById(id);

    if (!existing) {
      return null;
    }

    const updated: DefectRecord = {
      ...existing,
      ...changes,
      id: existing.id,
    };

    this.validateOrThrow(updated);

    return this.repository.update(id, changes);
  }

  async remove(id: string): Promise<boolean> {
    this.validateId(id);

    return this.repository.remove(id);
  }

  async count(): Promise<number> {
    return this.repository.count();
  }

  validate(record: DefectRecord): DefectValidationResult {
    return validateDefectRecord(record);
  }

  private validateOrThrow(record: DefectRecord): void {
    const result = this.validate(record);

    if (!result.valid) {
      throw new DefectServiceError(
        `Defect record validation failed: ${
          result.issues
            .map((issue) => issue.message)
            .join("; ")
        }`,
        "DEFECT_VALIDATION_FAILED"
      );
    }
  }

  private validateId(id: string): void {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new DefectServiceError(
        "A valid defect record identifier is required.",
        "INVALID_DEFECT_ID"
      );
    }
  }
}
