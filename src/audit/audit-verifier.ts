
import { createHash, randomUUID } from "node:crypto";

export type VerificationSeverity = "INFO" | "WARNING" | "ERROR";

export interface AuditEvidence {
  evidenceId: string;
  source: string;
  reference: string;
  expectedHash: string;
  actualHash: string;
}

export interface AuditVerificationInput {
  recordId: string;
  recordHash: string;
  previousHash: string;
  payload: Record<string, unknown>;
  expectedPreviousHash: string;
}

export interface VerificationFinding {
  id: string;
  recordId: string;
  severity: VerificationSeverity;
  code: string;
  message: string;
  timestamp: string;
}

export interface VerificationReport {
  verificationId: string;
  startedAt: string;
  completedAt: string;
  valid: boolean;
  recordsChecked: number;
  findings: VerificationFinding[];
  evidenceChecked: number;
}

export interface AuditVerifierOptions {
  requireEvidenceReferences?: boolean;
  maximumFindings?: number;
}

const HASH_PATTERN = /^[a-f0-9]{64}$/i;

export class AuditVerifier {
  private readonly maximumFindings: number;
  private readonly requireEvidenceReferences: boolean;
  private findings: VerificationFinding[] = [];

  constructor(options: AuditVerifierOptions = {}) {
    this.maximumFindings = options.maximumFindings ?? 1000;
    this.requireEvidenceReferences =
      options.requireEvidenceReferences ?? false;

    if (
      !Number.isInteger(this.maximumFindings) ||
      this.maximumFindings < 1
    ) {
      throw new Error("Invalid maximum findings value.");
    }
  }

  verifyRecord(input: AuditVerificationInput): {
    valid: boolean;
    findings: VerificationFinding[];
  } {
    const findings: VerificationFinding[] = [];

    if (!input.recordId.trim()) {
      findings.push(this.createFinding(
        "UNKNOWN",
        "MISSING_RECORD_ID",
        "Audit record ID is missing.",
        "ERROR"
      ));
    }

    if (!HASH_PATTERN.test(input.recordHash)) {
      findings.push(this.createFinding(
        input.recordId,
        "INVALID_RECORD_HASH_FORMAT",
        "Record hash is not a valid SHA-256 hexadecimal value.",
        "ERROR"
      ));
    }

    if (!HASH_PATTERN.test(input.previousHash)) {
      findings.push(this.createFinding(
        input.recordId,
        "INVALID_PREVIOUS_HASH_FORMAT",
        "Previous hash is not a valid SHA-256 hexadecimal value.",
        "ERROR"
      ));
    }

    if (input.previousHash !== input.expectedPreviousHash) {
      findings.push(this.createFinding(
        input.recordId,
        "HASH_CHAIN_DISCONTINUITY",
        "Record does not reference the expected preceding hash.",
        "ERROR"
      ));
    }

    const calculatedHash = this.hashPayload(
      input.payload,
      input.previousHash
    );

    if (calculatedHash !== input.recordHash) {
      findings.push(this.createFinding(
        input.recordId,
        "RECORD_HASH_MISMATCH",
        "Calculated payload hash does not match the recorded hash.",
        "ERROR"
      ));
    }

    this.storeFindings(findings);

    return {
      valid: findings.length === 0,
      findings
    };
  }

  verifyChain(
    records: AuditVerificationInput[],
    genesisHash = "0".repeat(64)
  ): VerificationReport {
    const startedAt = new Date().toISOString();
    const verificationId = randomUUID();
    const findings: VerificationFinding[] = [];

    let expectedPreviousHash = genesisHash;
    let recordsChecked = 0;

    if (!HASH_PATTERN.test(genesisHash)) {
      findings.push(this.createFinding(
        "CHAIN",
        "INVALID_GENESIS_HASH",
        "The supplied genesis hash is invalid.",
        "ERROR"
      ));
    }

    for (const record of records) {
      const result = this.verifyRecord({
        ...record,
        expectedPreviousHash
      });

      findings.push(...result.findings);
      recordsChecked++;

      expectedPreviousHash = record.recordHash;
    }

    const limitedFindings = findings.slice(0, this.maximumFindings);
    this.storeFindings(limitedFindings);

    const completedAt = new Date().toISOString();

    return {
      verificationId,
      startedAt,
      completedAt,
      valid: findings.length === 0,
      recordsChecked,
      findings: limitedFindings,
      evidenceChecked: 0
    };
  }

  verifyEvidence(evidence: AuditEvidence): {
    valid: boolean;
    finding?: VerificationFinding;
  } {
    const validFormat =
      HASH_PATTERN.test(evidence.expectedHash) &&
      HASH_PATTERN.test(evidence.actualHash);

    if (!validFormat || evidence.expectedHash !== evidence.actualHash) {
      const finding = this.createFinding(
        evidence.evidenceId,
        "EVIDENCE_HASH_MISMATCH",
        "Evidence hash is invalid or does not match the expected hash.",
        "ERROR"
      );

      this.storeFindings([finding]);

      return {
        valid: false,
        finding
      };
    }

    return { valid: true };
  }

  verifyEvidenceCollection(
    evidence: AuditEvidence[]
  ): {
    valid: boolean;
    checked: number;
    findings: VerificationFinding[];
  } {
    const findings: VerificationFinding[] = [];

    for (const item of evidence) {
      const result = this.verifyEvidence(item);

      if (result.finding) {
        findings.push(result.finding);
      }
    }

    if (this.requireEvidenceReferences && evidence.length === 0) {
      findings.push(this.createFinding(
        "EVIDENCE_COLLECTION",
        "MISSING_EVIDENCE",
        "Required audit evidence references were not supplied.",
        "ERROR"
      ));
    }

    this.storeFindings(findings);

    return {
      valid: findings.length === 0,
      checked: evidence.length,
      findings: findings.slice(0, this.maximumFindings)
    };
  }

  getFindings(options: {
    severity?: VerificationSeverity;
    recordId?: string;
    limit?: number;
  } = {}): VerificationFinding[] {
    const limit = options.limit ?? 100;

    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error("Invalid findings limit.");
    }

    return this.findings
      .filter(item =>
        (!options.severity || item.severity === options.severity) &&
        (!options.recordId || item.recordId === options.recordId)
      )
      .slice(-limit)
      .map(item => ({ ...item }));
  }

  clearFindings(): void {
    this.findings = [];
  }

  private hashPayload(
    payload: Record<string, unknown>,
    previousHash: string
  ): string {
    const canonicalPayload = this.canonicalize(payload);

    return createHash("sha256")
      .update(`${previousHash}:${canonicalPayload}`)
      .digest("hex");
  }

  private canonicalize(value: unknown): string {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "boolean"
    ) {
      return JSON.stringify(value);
    }

    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new Error("Non-finite numbers are not valid audit values.");
      }

      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value.map(item => this.canonicalize(item)).join(",")}]`;
    }

    if (typeof value === "object") {
      const object = value as Record<string, unknown>;
      const keys = Object.keys(object).sort();

      return `{${keys.map(key =>
        `${JSON.stringify(key)}:${this.canonicalize(object[key])}`
      ).join(",")}}`;
    }

    throw new Error("Unsupported value in audit payload.");
  }

  private createFinding(
    recordId: string,
    code: string,
    message: string,
    severity: VerificationSeverity
  ): VerificationFinding {
    return {
      id: randomUUID(),
      recordId,
      severity,
      code,
      message,
      timestamp: new Date().toISOString()
    };
  }

  private storeFindings(findings: VerificationFinding[]): void {
    this.findings.push(...findings);

    if (this.findings.length > this.maximumFindings) {
      this.findings = this.findings.slice(-this.maximumFindings);
    }
  }
}
