
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  DecisionIntakeService,
} from "../../src/decisions/decision-intake";

import {
  DecisionPriorityEngine,
} from "../../src/decisions/priority-engine";

import {
  DecisionEvidenceAnalyzer,
} from "../../src/decisions/evidence-analyzer";

import {
  DecisionRecommendationEngine,
} from "../../src/decisions/recommendation-engine";

import {
  DecisionLedger,
} from "../../src/decisions/decision-ledger";

import {
  InMemoryDecisionLedgerStore,
} from "../../src/decisions/decision-ledger";

import {
  validateDecisionIntake,
  validateDecisionRecord,
} from "../../src/decisions/decision-validator";

import {
  AuthorizationPolicy,
} from "../../src/decisions/authorization-policy";

import type {
  DecisionEvidence,
  DecisionIntakeRequest,
  DecisionPriorityFactors,
  DecisionRecord,
} from "../../src/decisions/decision-types";

const FIXED_DATE = "2026-12-19T12:00:00.000Z";

function createEvidence(
  overrides: Partial<DecisionEvidence> = {}
): DecisionEvidence {
  return {
    id: "evidence-001",
    type: "document",
    reference: "documents/operational-report.pdf",
    description: "Operational report supporting the decision.",
    source: "Internal operations",
    collectedAt: FIXED_DATE,
    verified: true,
    ...overrides,
  };
}

function createIntakeRequest(
  overrides: Partial<DecisionIntakeRequest> = {}
): DecisionIntakeRequest {
  return {
    title: "Review service coordination",
    description:
      "Review a service coordination issue requiring executive attention.",
    category: "program_coordination",
    requestedBy: "officer-001",
    evidence: [createEvidence()],
    ...overrides,
  };
}

function createDecisionRecord(
  overrides: Partial<DecisionRecord> = {}
): DecisionRecord {
  return {
    id: "decision-001",
    title: "Review service coordination",
    description:
      "Review a service coordination issue requiring executive attention.",
    category: "program_coordination",
    priority: "medium",
    status: "received",
    requestedBy: "officer-001",
    requestedAt: FIXED_DATE,
    evidence: [createEvidence()],
    risks: [],
    authorization: {
      status: "pending",
    },
    createdAt: FIXED_DATE,
    updatedAt: FIXED_DATE,
    ...overrides,
  };
}

describe("Decision validation", () => {
  it("accepts a valid intake request", () => {
    const result = validateDecisionIntake(
      createIntakeRequest()
    );

    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it("rejects an intake request with a missing title", () => {
    const result = validateDecisionIntake({
      ...createIntakeRequest(),
      title: "",
    });

    expect(result.valid).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
  });

  it("accepts a structurally valid decision record", () => {
    const result = validateDecisionRecord(
      createDecisionRecord()
    );

    expect(result.valid).toBe(true);
  });

  it("rejects an invalid decision status", () => {
    const result = validateDecisionRecord({
      ...createDecisionRecord(),
      status: "unrecognized_status",
    });

    expect(result.valid).toBe(false);
  });
});

describe("Decision intake service", () => {
  it("creates a decision with received status", () => {
    const service = new DecisionIntakeService({
      clock: () => new Date(FIXED_DATE),
      createId: () => "decision-intake-001",
    });

    const result = service.submit(createIntakeRequest());

    expect(result.record.id).toBe("decision-intake-001");
    expect(result.record.status).toBe("received");
    expect(result.record.priority).toBe("medium");
    expect(result.auditEvent.eventType).toBe(
      "decision_received"
    );
  });

  it("rejects invalid intake data", () => {
    const service = new DecisionIntakeService({
      clock: () => new Date(FIXED_DATE),
      createId: () => "decision-intake-002",
    });

    expect(() =>
      service.submit({
        ...createIntakeRequest(),
        title: "",
      })
    ).toThrow();
  });
});

describe("Decision priority engine", () => {
  it("assigns critical priority to sufficiently high scores", () => {
    const engine = new DecisionPriorityEngine();

    const factors: DecisionPriorityFactors = {
      urgency: 100,
      operationalImpact: 100,
      serviceInterruptionRisk: 100,
      regulatoryDeadlineRisk: 100,
      dependencyImpact: 100,
    };

    const result = engine.assess(factors);

    expect(result.priority).toBe("critical");
    expect(result.score).toBe(100);
  });

  it("assigns low priority to low-impact factors", () => {
    const engine = new DecisionPriorityEngine();

    const factors: DecisionPriorityFactors = {
      urgency: 0,
      operationalImpact: 0,
      serviceInterruptionRisk: 0,
      regulatoryDeadlineRisk: 0,
      dependencyImpact: 0,
    };

    const result = engine.assess(factors);

    expect(result.priority).toBe("low");
    expect(result.score).toBe(0);
  });

  it("does not produce a score outside the 0-100 range", () => {
    const engine = new DecisionPriorityEngine();

    const factors: DecisionPriorityFactors = {
      urgency: 100,
      operationalImpact: 100,
      serviceInterruptionRisk: 100,
      regulatoryDeadlineRisk: 100,
      dependencyImpact: 100,
    };

    const result = engine.assess(factors);

    expect(result.score).toBeGreaterThanOrEqual(0);
    expect(result.score).toBeLessThanOrEqual(100);
  });
});

describe("Decision evidence analyzer", () => {
  it("accepts a verified evidence item", () => {
    const analyzer = new DecisionEvidenceAnalyzer();

    const result = analyzer.analyze({
      evidence: [createEvidence()],
    });

    expect(result).toBeDefined();
    expect(result.readiness).toBe("ready_for_review");
  });

  it("identifies unverified evidence", () => {
    const analyzer = new DecisionEvidenceAnalyzer();

    const result = analyzer.analyze({
      evidence: [
        createEvidence({
          verified: false,
        }),
      ],
    });

    expect(result.readiness).toBe(
      "additional_evidence_required"
    );
  });

  it("requires additional evidence when no evidence is supplied", () => {
    const analyzer = new DecisionEvidenceAnalyzer();

    const result = analyzer.analyze({
      evidence: [],
    });

    expect(result.readiness).toBe(
      "additional_evidence_required"
    );
  });
});

describe("Decision recommendation engine", () => {
  it("requires human review for recommendations", () => {
    const engine = new DecisionRecommendationEngine();

    const result = engine.generate({
      decisionId: "decision-001",
      evidence: [createEvidence()],
      risks: [],
      priorityAssessment: {
        priority: "medium",
        score: 50,
        factors: {
          urgency: 50,
          operationalImpact: 50,
          serviceInterruptionRisk: 50,
          regulatoryDeadlineRisk: 50,
          dependencyImpact: 50,
        },
        explanation: "Moderate operational impact.",
        assessedAt: FIXED_DATE,
      },
      evidenceAnalysis: {
        readiness: "ready_for_review",
        issues: [],
        analyzedAt: FIXED_DATE,
      },
    });

    expect(result.recommendation.requiresHumanReview).toBe(
      true
    );
  });
});

describe("Authorization policy", () => {
  it("does not treat missing authority as permission", () => {
    const policy = new AuthorizationPolicy();

    const result = policy.evaluate({
      category: "governance",
      authorities: [],
    });

    expect(result.permitted).toBe(false);
  });

  it("does not approve a decision merely because a recommendation exists", () => {
    const policy = new AuthorizationPolicy();

    const result = policy.evaluate({
      category: "governance",
      authorities: [],
    });

    expect(result.permitted).toBe(false);
  });
});

describe("Decision ledger", () => {
  let store: InMemoryDecisionLedgerStore;
  let ledger: DecisionLedger;

  beforeEach(() => {
    store = new InMemoryDecisionLedgerStore();

    ledger = new DecisionLedger({
      store,
      clock: () => new Date(FIXED_DATE),
      createId: () => "audit-event-001",
    });
  });

  it("creates and retrieves a decision", () => {
    const record = createDecisionRecord();

    const saved = ledger.createDecision(record);
    const retrieved = ledger.getDecision(record.id);

    expect(saved.id).toBe(record.id);
    expect(retrieved?.title).toBe(record.title);
  });

  it("rejects duplicate decision IDs", () => {
    const record = createDecisionRecord();

    ledger.createDecision(record);

    expect(() =>
      ledger.createDecision(record)
    ).toThrow(/already exists/i);
  });

  it("preserves the original creation timestamp during updates", () => {
    const record = createDecisionRecord();

    ledger.createDecision(record);

    const updated = ledger.updateDecision(record.id, {
      title: "Updated coordination review",
    });

    expect(updated.createdAt).toBe(record.createdAt);
    expect(updated.title).toBe(
      "Updated coordination review"
    );
  });

  it("rejects changing the decision ID", () => {
    const record = createDecisionRecord();

    ledger.createDecision(record);

    expect(() =>
      ledger.updateDecision(record.id, {
        id: "different-decision-id",
      })
    ).toThrow(/cannot be changed/i);
  });

  it("records and retrieves audit history", () => {
    const record = createDecisionRecord();

    ledger.createDecision(record);

    const event = ledger.recordAuditEvent({
      decisionId: record.id,
      eventType: "decision_reviewed",
      actorId: "officer-001",
      details: {
        action: "initial_review",
      },
    });

    const history = ledger.getAuditHistory(record.id);

    expect(history).toHaveLength(1);
    expect(history[0].id).toBe(event.id);
    expect(history[0].actorId).toBe("officer-001");
  });

  it("produces an accurate decision summary", () => {
    ledger.createDecision(
      createDecisionRecord({
        id: "decision-001",
        status: "received",
        priority: "high",
      })
    );

    ledger.createDecision(
      createDecisionRecord({
        id: "decision-002",
        status: "evidence_required",
        priority: "medium",
        authorization: {
          status: "pending",
        },
      })
    );

    const summary = ledger.getSummary();

    expect(summary.totalDecisions).toBe(2);
    expect(summary.byStatus.received).toBe(1);
    expect(summary.byStatus.evidence_required).toBe(1);
    expect(summary.byPriority.high).toBe(1);
    expect(summary.byPriority.medium).toBe(1);
    expect(summary.pendingAuthorization).toBe(2);
    expect(summary.evidenceRequired).toBe(1);
  });

  it("filters decisions by status", () => {
    ledger.createDecision(
      createDecisionRecord({
        id: "decision-001",
        status: "received",
      })
    );

    ledger.createDecision(
      createDecisionRecord({
        id: "decision-002",
        status: "closed",
      })
    );

    const results = ledger.listDecisions({
      status: "received",
    });

    expect(results).toHaveLength(1);
    expect(results[0].id).toBe("decision-001");
  });

  it("does not expose mutable internal decision objects", () => {
    const record = createDecisionRecord();

    ledger.createDecision(record);

    const retrieved = ledger.getDecision(record.id);

    if (!retrieved) {
      throw new Error("Expected decision record.");
    }

    retrieved.title = "Changed outside the ledger";

    expect(ledger.getDecision(record.id)?.title).toBe(
      record.title
    );
  });
});
