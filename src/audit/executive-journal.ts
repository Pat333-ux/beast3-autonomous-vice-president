
import { createHash, randomUUID } from "node:crypto";

export type JournalCategory =
  | "EXECUTIVE_DECISION"
  | "GOVERNANCE"
  | "OPERATIONS"
  | "DELEGATION"
  | "APPROVAL"
  | "FINANCE"
  | "COMPLIANCE"
  | "SECURITY"
  | "SUCCESSION"
  | "INCIDENT"
  | "GENERAL";

export type JournalVisibility =
  | "INTERNAL"
  | "RESTRICTED"
  | "CONFIDENTIAL";

export interface ExecutiveJournalInput {
  actorId: string;
  category: JournalCategory;
  title: string;
  description: string;
  visibility?: JournalVisibility;
  relatedRecordIds?: string[];
  policyReference?: string;
  authorizationReference?: string;
  occurredAt?: string;
  metadata?: Record<string, unknown>;
}

export interface ExecutiveJournalEntry {
  id: string;
  sequence: number;
  actorId: string;
  category: JournalCategory;
  title: string;
  description: string;
  visibility: JournalVisibility;
  relatedRecordIds: string[];
  policyReference?: string;
  authorizationReference?: string;
  occurredAt: string;
  recordedAt: string;
  metadata: Record<string, unknown>;
  previousHash: string;
  entryHash: string;
}

export interface JournalQuery {
  category?: JournalCategory;
  actorId?: string;
  visibility?: JournalVisibility;
  from?: string;
  to?: string;
  limit?: number;
}

const GENESIS_HASH = "0".repeat(64);

const VALID_CATEGORIES: JournalCategory[] = [
  "EXECUTIVE_DECISION",
  "GOVERNANCE",
  "OPERATIONS",
  "DELEGATION",
  "APPROVAL",
  "FINANCE",
  "COMPLIANCE",
  "SECURITY",
  "SUCCESSION",
  "INCIDENT",
  "GENERAL"
];

const VALID_VISIBILITY: JournalVisibility[] = [
  "INTERNAL",
  "RESTRICTED",
  "CONFIDENTIAL"
];

export class ExecutiveJournal {
  private entries: ExecutiveJournalEntry[] = [];
  private readonly maximumEntries: number;

  constructor(maximumEntries = 20000) {
    if (!Number.isInteger(maximumEntries) || maximumEntries < 1) {
      throw new Error("Invalid journal capacity.");
    }

    this.maximumEntries = maximumEntries;
  }

  record(input: ExecutiveJournalInput): ExecutiveJournalEntry {
    this.validateInput(input);

    if (this.entries.length >= this.maximumEntries) {
      throw new Error(
        "Executive journal capacity reached. Archive entries before continuing."
      );
    }

    const previousHash =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].entryHash
        : GENESIS_HASH;

    const entry: ExecutiveJournalEntry = {
      id: randomUUID(),
      sequence: this.entries.length + 1,
      actorId: input.actorId,
      category: input.category,
      title: input.title.trim(),
      description: input.description.trim(),
      visibility: input.visibility ?? "INTERNAL",
      relatedRecordIds: [...(input.relatedRecordIds ?? [])],
      policyReference: input.policyReference,
      authorizationReference: input.authorizationReference,
      occurredAt: input.occurredAt ?? new Date().toISOString(),
      recordedAt: new Date().toISOString(),
      metadata: this.sanitizeMetadata(input.metadata),
      previousHash,
      entryHash: ""
    };

    entry.entryHash = this.calculateHash(entry);

    this.entries.push(entry);

    return this.cloneEntry(entry);
  }

  getById(id: string): ExecutiveJournalEntry | undefined {
    const entry = this.entries.find(item => item.id === id);

    return entry ? this.cloneEntry(entry) : undefined;
  }

  query(options: JournalQuery = {}): ExecutiveJournalEntry[] {
    const limit = options.limit ?? 100;

    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("Invalid journal query limit.");
    }

    const from = options.from
      ? this.parseDate(options.from, "from")
      : undefined;

    const to = options.to
      ? this.parseDate(options.to, "to")
      : undefined;

    if (from && to && from > to) {
      throw new Error("The start date must not exceed the end date.");
    }

    return this.entries
      .filter(entry => {
        const occurredAt = Date.parse(entry.occurredAt);

        return (
          (!options.category || entry.category === options.category) &&
          (!options.actorId || entry.actorId === options.actorId) &&
          (!options.visibility || entry.visibility === options.visibility) &&
          (!from || occurredAt >= from) &&
          (!to || occurredAt <= to)
        );
      })
      .slice(-limit)
      .map(entry => this.cloneEntry(entry));
  }

  getLatest(limit = 20): ExecutiveJournalEntry[] {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("Invalid journal limit.");
    }

    return this.entries
      .slice(-limit)
      .reverse()
      .map(entry => this.cloneEntry(entry));
  }

  getSummary(): {
    totalEntries: number;
    categories: Record<JournalCategory, number>;
    visibilityCounts: Record<JournalVisibility, number>;
    latestEntryAt?: string;
  } {
    const categories = Object.fromEntries(
      VALID_CATEGORIES.map(category => [category, 0])
    ) as Record<JournalCategory, number>;

    const visibilityCounts = Object.fromEntries(
      VALID_VISIBILITY.map(level => [level, 0])
    ) as Record<JournalVisibility, number>;

    for (const entry of this.entries) {
      categories[entry.category]++;
      visibilityCounts[entry.visibility]++;
    }

    return {
      totalEntries: this.entries.length,
      categories,
      visibilityCounts,
      latestEntryAt: this.entries[this.entries.length - 1]?.recordedAt
    };
  }

  verifyIntegrity(): {
    valid: boolean;
    checkedEntries: number;
    failedEntryId?: string;
  } {
    let previousHash = GENESIS_HASH;

    for (let index = 0; index < this.entries.length; index++) {
      const entry = this.entries[index];

      if (
        entry.sequence !== index + 1 ||
        entry.previousHash !== previousHash ||
        this.calculateHash(entry) !== entry.entryHash
      ) {
        return {
          valid: false,
          checkedEntries: index,
          failedEntryId: entry.id
        };
      }

      previousHash = entry.entryHash;
    }

    return {
      valid: true,
      checkedEntries: this.entries.length
    };
  }

  exportJournal(): ExecutiveJournalEntry[] {
    return this.entries.map(entry => this.cloneEntry(entry));
  }

  private validateInput(input: ExecutiveJournalInput): void {
    if (
      !input.actorId?.trim() ||
      !input.title?.trim() ||
      !input.description?.trim()
    ) {
      throw new Error(
        "Actor, title, and description are required."
      );
    }

    if (!VALID_CATEGORIES.includes(input.category)) {
      throw new Error("Invalid journal category.");
    }

    if (
      input.visibility &&
      !VALID_VISIBILITY.includes(input.visibility)
    ) {
      throw new Error("Invalid journal visibility.");
    }

    if (input.occurredAt) {
      this.parseDate(input.occurredAt, "occurredAt");
    }

    if (
      input.relatedRecordIds &&
      (
        !Array.isArray(input.relatedRecordIds) ||
        input.relatedRecordIds.some(
          id => typeof id !== "string" || !id.trim()
        )
      )
    ) {
      throw new Error("Invalid related record references.");
    }
  }

  private parseDate(value: string, field: string): number {
    const parsed = Date.parse(value);

    if (!Number.isFinite(parsed)) {
      throw new Error(`Invalid ${field} date.`);
    }

    return parsed;
  }

  private sanitizeMetadata(
    metadata?: Record<string, unknown>
  ): Record<string, unknown> {
    if (!metadata) return {};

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

    for (const [key, value] of Object.entries(metadata)) {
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

  private calculateHash(entry: ExecutiveJournalEntry): string {
    const payload = {
      id: entry.id,
      sequence: entry.sequence,
      actorId: entry.actorId,
      category: entry.category,
      title: entry.title,
      description: entry.description,
      visibility: entry.visibility,
      relatedRecordIds: entry.relatedRecordIds,
      policyReference: entry.policyReference ?? null,
      authorizationReference: entry.authorizationReference ?? null,
      occurredAt: entry.occurredAt,
      recordedAt: entry.recordedAt,
      metadata: entry.metadata,
      previousHash: entry.previousHash
    };

    return createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
  }

  private cloneEntry(
    entry: ExecutiveJournalEntry
  ): ExecutiveJournalEntry {
    return {
      ...entry,
      relatedRecordIds: [...entry.relatedRecordIds],
      metadata: { ...entry.metadata }
    };
  }
}
