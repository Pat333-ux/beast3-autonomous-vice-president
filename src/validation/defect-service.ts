```typescript
import {
  DefectRecord,
  DefectValidationResult,
} from "./defect-types";

import { validateDefectRecord } from "./defect-validator";
import { DefectRepository } from "../database/defect-repository";

export class DefectServiceError extends Error {
  constructor(
    message: string,
    public readonly code: string,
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
    if (!options?.repository) {
      throw new DefectServiceError(
        "A defect repository is required.",
        "DEFECT_REPOSITORY_REQUIRED",
      );
    }

    this.repository = options.repository;
  }

  async create(record: DefectRecord): Promise<DefectRecord> {
    this.validateOrThrow(record);

    const existing = await this.repository.getById(record.id);

    if (existing) {
      throw new DefectServiceError(
        `Defect record ${record.id} already exists.`,
        "DEFECT_ALREADY_EXISTS",
      );
    }

    try {
      return await this.repository.create(record);
    } catch (error) {
      if (this.isDuplicateError(error)) {
        throw new DefectServiceError(
          `Defect record ${record.id} already exists.`,
          "DEFECT_ALREADY_EXISTS",
        );
      }

      throw error;
    }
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
    changes: Partial<Omit<DefectRecord, "id">>,
  ): Promise<DefectRecord | null> {
    this.validateId(id);

    if (!changes || typeof changes !== "object" || Array.isArray(changes)) {
      throw new DefectServiceError(
        "Valid defect update data is required.",
        "INVALID_DEFECT_UPDATE",
      );
    }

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
      const messages = result.issues
        .map((issue) => issue.message)
        .join("; ");

      throw new DefectServiceError(
        `Defect record validation failed: ${messages}`,
        "DEFECT_VALIDATION_FAILED",
      );
    }
  }

  private validateId(id: string): void {
    if (typeof id !== "string" || id.trim().length === 0) {
      throw new DefectServiceError(
        "A valid defect record identifier is required.",
        "INVALID_DEFECT_ID",
      );
    }
  }

  private isDuplicateError(error: unknown): boolean {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error
    ) {
      return (error as { code?: string }).code === "23505";
    }

    return false;
  }
}
```
