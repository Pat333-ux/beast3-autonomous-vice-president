
import {
  createHash,
  timingSafeEqual
} from "node:crypto";

export type IntegrityStatus =
  | "PASS"
  | "FAIL"
  | "WARNING";

export interface IntegrityCheck {
  checkId: string;
  component: string;
  description: string;
  status: IntegrityStatus;
  expectedHash?: string;
  actualHash?: string;
  checkedAt: string;
  details?: string;
}

export interface IntegrityReport {
  reportId: string;
  generatedAt: string;
  overallStatus: IntegrityStatus;
  totalChecks: number;
  passed: number;
  failed: number;
  warnings: number;
  checks: IntegrityCheck[];
}

export interface IntegrityInput {
  component: string;
  description: string;
  expectedHash: string;
  actualContent: string;
}

export interface ChainIntegritySource {
  verify(): {
    valid: boolean;
    verifiedEntries: number;
    failedSequence?: number;
    reason: string;
  };
}

export class IntegrityValidator {
  private readonly checks: IntegrityCheck[] = [];

  validateHash(input: IntegrityInput): IntegrityCheck {
    if (
      !input.component.trim() ||
      !input.description.trim() ||
      !input.expectedHash.trim()
    ) {
      throw new Error(
        "Integrity check metadata is required."
      );
    }

    const actualHash = createHash("sha256")
      .update(input.actualContent, "utf8")
      .digest("hex");

    const valid = this.constantTimeCompare(
      input.expectedHash,
      actualHash
    );

    return this.record({
      component: input.component,
      description: input.description,
      status: valid ? "PASS" : "FAIL",
      expectedHash: input.expectedHash,
      actualHash,
      details: valid
        ? "Content fingerprint matches expected hash."
        : "Content fingerprint does not match expected hash."
    });
  }

  validateHashChain(
    source: ChainIntegritySource
  ): IntegrityCheck {
    const result = source.verify();

    return this.record({
      component: "HASH_CHAIN",
      description: "Hash-chain integrity verification",
      status: result.valid ? "PASS" : "FAIL",
      details: result.valid
        ? `${result.verifiedEntries} entries verified.`
        : `Verification failed: ${result.reason}; sequence ${result.failedSequence ?? "unknown"}.`
    });
  }

  recordWarning(
    component: string,
    description: string,
    details: string
  ): IntegrityCheck {
    if (
      !component.trim() ||
      !description.trim() ||
      !details.trim()
    ) {
      throw new Error(
        "Warning metadata is required."
      );
    }

    return this.record({
      component,
      description,
      status: "WARNING",
      details
    });
  }

  generateReport(): IntegrityReport {
    const checks = this.checks.map(
      (check) => structuredClone(check)
    );

    const passed = checks.filter(
      (check) => check.status === "PASS"
    ).length;

    const failed = checks.filter(
      (check) => check.status === "FAIL"
    ).length;

    const warnings = checks.filter(
      (check) => check.status === "WARNING"
    ).length;

    let overallStatus: IntegrityStatus = "PASS";

    if (failed > 0) {
      overallStatus = "FAIL";
    } else if (warnings > 0) {
      overallStatus = "WARNING";
    }

    return {
      reportId: cryptoRandomId(),
      generatedAt: new Date().toISOString(),
      overallStatus,
      totalChecks: checks.length,
      passed,
      failed,
      warnings,
      checks
    };
  }

  getChecks(): IntegrityCheck[] {
    return this.checks.map(
      (check) => structuredClone(check)
    );
  }

  clearChecks(): void {
    this.checks.length = 0;
  }

  private record(
    input: Omit<IntegrityCheck, "checkId" | "checkedAt">
  ): IntegrityCheck {
    const check: IntegrityCheck = {
      checkId: cryptoRandomId(),
      checkedAt: new Date().toISOString(),
      ...input
    };

    this.checks.push(check);

    return structuredClone(check);
  }

  private constantTimeCompare(
    expected: string,
    actual: string
  ): boolean {
    if (
      !/^[a-f0-9]{64}$/i.test(expected) ||
      !/^[a-f0-9]{64}$/i.test(actual)
    ) {
      return false;
    }

    const expectedBuffer = Buffer.from(
      expected,
      "hex"
    );

    const actualBuffer = Buffer.from(
      actual,
      "hex"
    );

    return (
      expectedBuffer.length === actualBuffer.length &&
      timingSafeEqual(
        expectedBuffer,
        actualBuffer
      )
    );
  }
}

function cryptoRandomId(): string {
  return createHash("sha256")
    .update(
      `${Date.now()}:${Math.random()}:${Math.random()}`
    )
    .digest("hex")
    .slice(0, 32);
}
