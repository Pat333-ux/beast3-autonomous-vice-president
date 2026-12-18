
import {
  createHash,
  randomUUID
} from "node:crypto";

export interface HashChainEntry {
  entryId: string;
  sequence: number;
  eventType: string;
  actorId: string;
  payloadHash: string;
  previousHash: string;
  entryHash: string;
  createdAt: string;
}

export interface HashChainVerification {
  valid: boolean;
  verifiedEntries: number;
  failedSequence?: number;
  reason:
    | "VALID"
    | "SEQUENCE_ERROR"
    | "PREVIOUS_HASH_MISMATCH"
    | "ENTRY_HASH_MISMATCH"
    | "INVALID_ENTRY";
}

export class HashChain {
  private readonly entries: HashChainEntry[] = [];

  private readonly genesisHash: string;

  constructor(genesisHash?: string) {
    this.genesisHash =
      genesisHash ??
      createHash("sha256")
        .update("BEAST3_AUTONOMOUS_VICE_PRESIDENT_GENESIS")
        .digest("hex");

    if (!/^[a-f0-9]{64}$/i.test(this.genesisHash)) {
      throw new Error(
        "Genesis hash must be a valid SHA-256 hexadecimal value."
      );
    }
  }

  append(
    eventType: string,
    actorId: string,
    payload: unknown
  ): HashChainEntry {
    if (
      !eventType.trim() ||
      !actorId.trim()
    ) {
      throw new Error(
        "Event type and actor ID are required."
      );
    }

    const payloadHash = this.hash(
      this.canonicalize(payload)
    );

    const previousHash =
      this.entries.length > 0
        ? this.entries[this.entries.length - 1].entryHash
        : this.genesisHash;

    const sequence = this.entries.length + 1;
    const createdAt = new Date().toISOString();

    const unsignedEntry = {
      entryId: randomUUID(),
      sequence,
      eventType,
      actorId,
      payloadHash,
      previousHash,
      createdAt
    };

    const entryHash = this.hash(
      this.canonicalize(unsignedEntry)
    );

    const entry: HashChainEntry = {
      ...unsignedEntry,
      entryHash
    };

    this.entries.push(entry);

    return structuredClone(entry);
  }

  verify(): HashChainVerification {
    let expectedPreviousHash = this.genesisHash;

    for (
      let index = 0;
      index < this.entries.length;
      index++
    ) {
      const entry = this.entries[index];
      const expectedSequence = index + 1;

      if (
        !entry.entryId ||
        !entry.eventType ||
        !entry.actorId ||
        !entry.payloadHash ||
        !entry.entryHash ||
        !entry.createdAt
      ) {
        return {
          valid: false,
          verifiedEntries: index,
          failedSequence: expectedSequence,
          reason: "INVALID_ENTRY"
        };
      }

      if (entry.sequence !== expectedSequence) {
        return {
          valid: false,
          verifiedEntries: index,
          failedSequence: expectedSequence,
          reason: "SEQUENCE_ERROR"
        };
      }

      if (
        entry.previousHash !== expectedPreviousHash
      ) {
        return {
          valid: false,
          verifiedEntries: index,
          failedSequence: expectedSequence,
          reason: "PREVIOUS_HASH_MISMATCH"
        };
      }

      const {
        entryHash,
        ...unsignedEntry
      } = entry;

      const recalculatedHash = this.hash(
        this.canonicalize(unsignedEntry)
      );

      if (recalculatedHash !== entryHash) {
        return {
          valid: false,
          verifiedEntries: index,
          failedSequence: expectedSequence,
          reason: "ENTRY_HASH_MISMATCH"
        };
      }

      expectedPreviousHash = entryHash;
    }

    return {
      valid: true,
      verifiedEntries: this.entries.length,
      reason: "VALID"
    };
  }

  getEntries(
    limit = 100
  ): HashChainEntry[] {
    if (
      !Number.isInteger(limit) ||
      limit < 1
    ) {
      throw new Error(
        "Limit must be a positive integer."
      );
    }

    return this.entries
      .slice(-limit)
      .map((entry) => structuredClone(entry));
  }

  getLatestHash(): string {
    if (this.entries.length === 0) {
      return this.genesisHash;
    }

    return this.entries[
      this.entries.length - 1
    ].entryHash;
  }

  getLength(): number {
    return this.entries.length;
  }

  private hash(value: string): string {
    return createHash("sha256")
      .update(value, "utf8")
      .digest("hex");
  }

  private canonicalize(value: unknown): string {
    if (
      value === null ||
      typeof value !== "object"
    ) {
      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value
        .map((item) => this.canonicalize(item))
        .join(",")}]`;
    }

    const object = value as Record<string, unknown>;

    const keys = Object.keys(object).sort();

    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${this.canonicalize(
            object[key]
          )}`
      )
      .join(",")}}`;
  }
}
