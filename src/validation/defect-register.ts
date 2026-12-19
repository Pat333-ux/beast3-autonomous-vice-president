
import {
  DefectRecord,
  DefectValidationResult,
} from "./defect-types";
import { validateDefectRecord } from "./defect-validator";

export interface DefectRegisterOperationResult {
  success: boolean;
  message: string;
  defect?: DefectRecord;
  validation?: DefectValidationResult;
}

export interface DefectRegisterListOptions {
  status?: DefectRecord["status"];
  severity?: DefectRecord["severity"];
}

function cloneRecord(record: DefectRecord): DefectRecord {
  return {
    ...record,
    evidence: record.evidence.map((item) => ({ ...item })),
    remediation: record.remediation
      ? { ...record.remediation }
      : undefined,
    verification: record.verification
      ? { ...record.verification }
      : undefined,
  };
}

/**
 * In-memory defect register for the executive administration engine.
 *
 * Important:
 * This implementation is intended for development and testing.
 * Records are lost when the application process stops.
 * Production deployments must replace this storage layer with
 * durable, access-controlled database persistence.
 */
export class DefectRegister {
  private readonly records = new Map<string, DefectRecord>();

  constructor(initialRecords: DefectRecord[] = []) {
    for (const record of initialRecords) {
      const result = this.add(record);

      if (!result.success) {
        throw new Error(
          `Unable to initialize defect register: ${result.message}`,
        );
      }
    }
  }

  add(record: DefectRecord): DefectRegisterOperationResult {
    if (this.records.has(record.id)) {
      return {
        success: false,
        message: `A defect with ID "${record.id}" already exists.`,
      };
    }

    const validation = validateDefectRecord(record);

    if (!validation.valid) {
      return {
        success: false,
        message: "Defect record failed validation.",
        validation,
      };
    }

    const storedRecord = cloneRecord(record);
    this.records.set(storedRecord.id, storedRecord);

    return {
      success: true,
      message: "Defect record added successfully.",
      defect: cloneRecord(storedRecord),
      validation,
    };
  }

  getById(id: string): DefectRecord | undefined {
    const record = this.records.get(id);

    return record ? cloneRecord(record) : undefined;
  }

  list(
    options: DefectRegisterListOptions = {},
  ): DefectRecord[] {
    return Array.from(this.records.values())
      .filter((record) => {
        if (
          options.status &&
          record.status !== options.status
        ) {
          return false;
        }

        if (
          options.severity &&
          record.severity !== options.severity
        ) {
          return false;
        }

        return true;
      })
      .map(cloneRecord);
  }

  update(
    id: string,
    changes: Partial<Omit<DefectRecord, "id" | "createdAt">>,
  ): DefectRegisterOperationResult {
    const existing = this.records.get(id);

    if (!existing) {
      return {
        success: false,
        message: `Defect "${id}" was not found.`,
      };
    }

    const updatedRecord: DefectRecord = {
      ...existing,
      ...changes,
      id: existing.id,
      createdAt: existing.createdAt,
    };

    const validation = validateDefectRecord(updatedRecord);

    if (!validation.valid) {
      return {
        success: false,
        message: "Updated defect record failed validation.",
        validation,
      };
    }

    const storedRecord = cloneRecord(updatedRecord);
    this.records.set(id, storedRecord);

    return {
      success: true,
      message: "Defect record updated successfully.",
      defect: cloneRecord(storedRecord),
      validation,
    };
  }

  remove(id: string): DefectRegisterOperationResult {
    const existing = this.records.get(id);

    if (!existing) {
      return {
        success: false,
        message: `Defect "${id}" was not found.`,
      };
    }

    this.records.delete(id);

    return {
      success: true,
      message: "Defect record removed successfully.",
      defect: cloneRecord(existing),
    };
  }

  get count(): number {
    return this.records.size;
  }

  clear(): void {
    this.records.clear();
  }
}
