
import {
  createHash,
  randomUUID
} from "node:crypto";

export type AuditExportFormat = "JSON" | "CSV";

export type AuditExportClassification =
  | "INTERNAL"
  | "RESTRICTED"
  | "CONFIDENTIAL";

export interface AuditExportRecord {
  id: string;
  timestamp: string;
  actorId: string;
  category: string;
  action: string;
  resource?: string;
  outcome: string;
  risk?: string;
  authorizationReference?: string;
  approvalReference?: string;
  details?: Record<string, unknown>;
}

export interface AuditExportRequest {
  requestedBy: string;
  format: AuditExportFormat;
  classification: AuditExportClassification;
  from?: string;
  to?: string;
  categories?: string[];
  includeDetails?: boolean;
  authorizationReference?: string;
  purpose: string;
}

export interface AuditExportArtifact {
  exportId: string;
  requestedBy: string;
  format: AuditExportFormat;
  classification: AuditExportClassification;
  purpose: string;
  recordCount: number;
  generatedAt: string;
  content: string;
  contentHash: string;
  manifestHash: string;
}

export interface AuditExportOptions {
  maximumRecords?: number;
  allowConfidentialExports?: boolean;
}

const HASH_PATTERN = /^[a-f0-9]{64}$/i;

const VALID_FORMATS: AuditExportFormat[] = [
  "JSON",
  "CSV"
];

const VALID_CLASSIFICATIONS: AuditExportClassification[] = [
  "INTERNAL",
  "RESTRICTED",
  "CONFIDENTIAL"
];

export class AuditExport {
  private readonly maximumRecords: number;
  private readonly allowConfidentialExports: boolean;

  constructor(options: AuditExportOptions = {}) {
    this.maximumRecords = options.maximumRecords ?? 5000;
    this.allowConfidentialExports =
      options.allowConfidentialExports ?? false;

    if (
      !Number.isInteger(this.maximumRecords) ||
      this.maximumRecords < 1
    ) {
      throw new Error("Invalid maximum export record count.");
    }
  }

  generate(
    records: AuditExportRecord[],
    request: AuditExportRequest
  ): AuditExportArtifact {
    this.validateRequest(request);

    if (!Array.isArray(records)) {
      throw new Error("Audit records must be an array.");
    }

    if (
      request.classification === "CONFIDENTIAL" &&
      !this.allowConfidentialExports
    ) {
      throw new Error("Confidential exports are disabled.");
    }

    const filtered = this.filterRecords(records, request);

    if (filtered.length > this.maximumRecords) {
      throw new Error(
        "Export exceeds the configured record limit."
      );
    }

    const sanitized = filtered.map(record =>
      this.sanitizeRecord(record, request)
    );

    const content = request.format === "JSON"
      ? this.toJson(sanitized)
      : this.toCsv(sanitized);

    const contentHash = this.sha256(content);
    const exportId = randomUUID();
    const generatedAt = new Date().toISOString();

    const manifest = {
      exportId,
      requestedBy: request.requestedBy,
      format: request.format,
      classification: request.classification,
      purpose: request.purpose,
      recordCount: sanitized.length,
      generatedAt,
      contentHash
    };

    return {
      ...manifest,
      content,
      manifestHash: this.sha256(JSON.stringify(manifest))
    };
  }

  verifyArtifact(
    artifact: AuditExportArtifact
  ): {
    valid: boolean;
    contentValid: boolean;
    manifestValid: boolean;
  } {
    const contentValid =
      this.sha256(artifact.content) === artifact.contentHash;

    const manifest = {
      exportId: artifact.exportId,
      requestedBy: artifact.requestedBy,
      format: artifact.format,
      classification: artifact.classification,
      purpose: artifact.purpose,
      recordCount: artifact.recordCount,
      generatedAt: artifact.generatedAt,
      contentHash: artifact.contentHash
    };

    const manifestValid =
      this.sha256(JSON.stringify(manifest)) === artifact.manifestHash;

    return {
      valid: contentValid && manifestValid,
      contentValid,
      manifestValid
    };
  }

  private validateRequest(request: AuditExportRequest): void {
    if (
      !request.requestedBy?.trim() ||
      !request.purpose?.trim()
    ) {
      throw new Error(
        "Export requester and purpose are required."
      );
    }

    if (!VALID_FORMATS.includes(request.format)) {
      throw new Error("Unsupported export format.");
    }

    if (!VALID_CLASSIFICATIONS.includes(request.classification)) {
      throw new Error("Invalid export classification.");
    }

    if (
      request.classification !== "INTERNAL" &&
      !request.authorizationReference?.trim()
    ) {
      throw new Error(
        "Restricted and confidential exports require an authorization reference."
      );
    }

    if (request.from) this.validateDate(request.from);
    if (request.to) this.validateDate(request.to);

    if (
      request.from &&
      request.to &&
      Date.parse(request.from) > Date.parse(request.to)
    ) {
      throw new Error("Export start date exceeds end date.");
    }
  }

  private validateDate(value: string): void {
    if (!Number.isFinite(Date.parse(value))) {
      throw new Error("Invalid export date.");
    }
  }

  private filterRecords(
    records: AuditExportRecord[],
    request: AuditExportRequest
  ): AuditExportRecord[] {
    const from = request.from
      ? Date.parse(request.from)
      : undefined;

    const to = request.to
      ? Date.parse(request.to)
      : undefined;

    return records.filter(record => {
      if (
        !record.id?.trim() ||
        !record.actorId?.trim() ||
        !record.timestamp?.trim()
      ) {
        return false;
      }

      const timestamp = Date.parse(record.timestamp);

      if (!Number.isFinite(timestamp)) return false;

      return (
        (from === undefined || timestamp >= from) &&
        (to === undefined || timestamp <= to) &&
        (
          !request.categories?.length ||
          request.categories.includes(record.category)
        )
      );
    });
  }

  private sanitizeRecord(
    record: AuditExportRecord,
    request: AuditExportRequest
  ): AuditExportRecord {
    const result: AuditExportRecord = {
      id: record.id,
      timestamp: record.timestamp,
      actorId: record.actorId,
      category: record.category,
      action: record.action,
      resource: record.resource,
      outcome: record.outcome,
      risk: record.risk,
      authorizationReference: record.authorizationReference,
      approvalReference: record.approvalReference
    };

    if (
      request.includeDetails &&
      request.classification === "CONFIDENTIAL" &&
      this.allowConfidentialExports
    ) {
      result.details = this.sanitizeDetails(record.details);
    }

    return result;
  }

  private sanitizeDetails(
    details?: Record<string, unknown>
  ): Record<string, unknown> {
    if (!details) return {};

    const blocked = [
      "password",
      "secret",
      "token",
      "privatekey",
      "ssn",
      "socialsecuritynumber",
      "medicalrecord",
      "diagnosis",
      "dateofbirth"
    ];

    const result: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(details)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");

      if (blocked.some(item => normalized.includes(item))) {
        result[key] = "[REDACTED]";
      } else if (
        value === null ||
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        result[key] = value;
      } else {
        result[key] = "[OMITTED]";
      }
    }

    return result;
  }

  private toJson(records: AuditExportRecord[]): string {
    return JSON.stringify(records, null, 2);
  }

  private toCsv(records: AuditExportRecord[]): string {
    const headers = [
      "id",
      "timestamp",
      "actorId",
      "category",
      "action",
      "resource",
      "outcome",
      "risk",
      "authorizationReference",
      "approvalReference"
    ];

    const escapeCsv = (value: unknown): string => {
      const text = value === undefined || value === null
        ? ""
        : String(value);

      return `"${text.replace(/"/g, '""')}"`;
    };

    const rows = records.map(record =>
      headers.map(header =>
        escapeCsv(record[header as keyof AuditExportRecord])
      ).join(",")
    );

    return [
      headers.join(","),
      ...rows
    ].join("\n");
  }

  private sha256(value: string): string {
    return createHash("sha256")
      .update(value)
      .digest("hex");
  }
}
