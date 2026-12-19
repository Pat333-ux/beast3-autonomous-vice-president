
import {
  type DecisionAuditEvent,
  type DecisionIntakeRequest,
  type DecisionRecord,
  type DecisionValidationIssue,
} from "./decision-types";

import {
  validateDecisionIntake,
} from "./decision-validator";

export interface DecisionIntakeResult {
  accepted: boolean;
  decision?: DecisionRecord;
  issues: DecisionValidationIssue[];
  auditEvent?: DecisionAuditEvent;
}

export interface DecisionIntakeOptions {
  clock?: () => Date;
  createId?: () => string;
}

export class DecisionIntakeError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = "DecisionIntakeError";
    this.code = code;
  }
}

function createDecisionId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `DEC-${globalThis.crypto.randomUUID()}`;
  }

  throw new DecisionIntakeError(
    "SECURE_ID_GENERATION_UNAVAILABLE",
    "Secure decision ID generation is unavailable.",
  );
}

function createAuditId(): string {
  if (
    typeof globalThis.crypto !== "undefined" &&
    typeof globalThis.crypto.randomUUID === "function"
  ) {
    return `AUD-${globalThis.crypto.randomUUID()}`;
  }

  throw new DecisionIntakeError(
    "SECURE_ID_GENERATION_UNAVAILABLE",
    "Secure audit ID generation is unavailable.",
  );
}

function cloneEvidence(
  evidence: DecisionIntakeRequest["evidence"],
): DecisionRecord["evidence"] {
  if (!evidence) {
    return [];
  }

  return evidence.map((item) => ({
    ...item,
  }));
}

function createInitialDecision(
  request: DecisionIntakeRequest,
  id: string,
  timestamp: string,
): DecisionRecord {
  return {
    id,
    title: request.title.trim(),
    description: request.description.trim(),
    category: request.category,
    priority: "medium",
    status: "received",
    requestedBy: request.requestedBy.trim(),
    requestedAt: timestamp,
    evidence: cloneEvidence(request.evidence),
    risks: [],
    authorization: {
      status: "pending",
    },
    ...(request.dueAt ? { dueAt: request.dueAt } : {}),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function createIntakeAuditEvent(
  decision: DecisionRecord,
  auditId: string,
  timestamp: string,
): DecisionAuditEvent {
  return {
    id: auditId,
    decisionId: decision.id,
    eventType: "decision_received",
    actorId: decision.requestedBy,
    occurredAt: timestamp,
    details: {
      category: decision.category,
      initialStatus: decision.status,
      evidenceCount: decision.evidence.length,
      intakeVersion: 1,
    },
  };
}

export class DecisionIntakeService {
  private readonly clock: () => Date;
  private readonly createId: () => string;

  public constructor(options: DecisionIntakeOptions = {}) {
    this.clock = options.clock ?? (() => new Date());
    this.createId = options.createId ?? createDecisionId;
  }

  public submit(
    input: unknown,
  ): DecisionIntakeResult {
    const validation = validateDecisionIntake(input);

    if (!validation.valid) {
      return {
        accepted: false,
        issues: validation.issues,
      };
    }

    const request = input as DecisionIntakeRequest;
    const now = this.clock();

    if (Number.isNaN(now.getTime())) {
      throw new DecisionIntakeError(
        "INVALID_SYSTEM_CLOCK",
        "The configured clock returned an invalid date.",
      );
    }

    const timestamp = now.toISOString();
    const decisionId = this.createId();

    if (
      typeof decisionId !== "string" ||
      decisionId.trim().length === 0
    ) {
      throw new DecisionIntakeError(
        "INVALID_DECISION_ID",
        "Decision ID generator returned an invalid identifier.",
      );
    }

    const decision = createInitialDecision(
      request,
      decisionId,
      timestamp,
    );

    const auditEvent = createIntakeAuditEvent(
      decision,
      createAuditId(),
      timestamp,
    );

    return {
      accepted: true,
      decision,
      issues: [],
      auditEvent,
    };
  }
}

export function createDecisionIntakeService(
  options: DecisionIntakeOptions = {},
): DecisionIntakeService {
  return new DecisionIntakeService(options);
}
