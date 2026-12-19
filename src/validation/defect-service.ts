```typescript
import type {
  DefectRecord,
  DefectValidationResult,
} from "./defect-types.js";

import { validateDefectRecord } from "./defect-validator.js";
import type { DefectRepository } from "../database/defect-repository.js";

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

    const existing = await this.repository.getById(record.defectId);

    if (existing) {
      throw new DefectServiceError(
        `Defect record ${record.defectId} already exists.`,
        "DEFECT_ALREADY_EXISTS",
      );
    }

    try {
      return await this.repository.create(record);
    } catch (error) {
      if (this.isDuplicateError(error)) {
        throw new DefectServiceError(
          `Defect record ${record.defectId} already exists.`,
          "DEFECT_ALREADY_EXISTS",
        );
      }

      throw error;
    }
  }

  async getById(defectId: string): Promise<DefectRecord | null> {
    this.validateId(defectId);

    return this.repository.getById(defectId);
  }

  async list(): Promise<DefectRecord[]> {
    return this.repository.list();
  }

  async update(
    defectId: string,
    changes: Partial<Omit<DefectRecord, "defectId">>,
  ): Promise<DefectRecord | null> {
    this.validateId(defectId);

    if (
      !changes ||
      typeof changes !== "object" ||
      Array.isArray(changes)
    ) {
      throw new DefectServiceError(
        "Valid defect update data is required.",
        "INVALID_DEFECT_UPDATE",
      );
    }

    const existing = await this.repository.getById(defectId);

    if (!existing) {
      return null;
    }

    const updated: DefectRecord = {
      ...existing,
      ...changes,
      defectId: existing.defectId,
      updatedAt: new Date().toISOString(),
    };

    this.validateOrThrow(updated);

    return this.repository.update(defectId, changes);
  }

  async remove(defectId: string): Promise<boolean> {
    this.validateId(defectId);

    return this.repository.remove(defectId);
  }

  async count(): Promise<number> {
    return this.repository.count();
  }

  validate(record: DefectRecord): DefectValidationResult {
    return validateDefectRecord(record);
  }

  validateOrThrow(record: DefectRecord): void {
    const result = this.validate(record);

    if (!result.valid) {
      const messages = result.issues
        .map((issue) => `${issue.field}: ${issue.message}`)
        .join("; ");

      throw new DefectServiceError(
        `Defect record validation failed: ${messages}`,
        "DEFECT_VALIDATION_FAILED",
      );
    }
  }

  private validateId(defectId: string): void {
    if (
      typeof defectId !== "string" ||
      defectId.trim().length === 0
    ) {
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
      return (
        (error as { code?: string }).code === "23505"
      );
    }

    return false;
  }
}
```
