
import { createHash, randomUUID } from "node:crypto";

export type DecisionType =
  | "EXECUTIVE"
  | "GOVERNANCE"
  | "OPERATIONAL"
  | "FINANCIAL"
  | "PROGRAM"
  | "COMPLIANCE"
  | "SECURITY"
  | "DELEGATED";

export type DecisionOutcome =
  | "APPROVED"
  | "DENIED"
  | "DEFERRED"
  | "ESCALATED"
  | "RECOMMENDED"
  | "CANCELLED";

export type DecisionRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export interface DecisionActor {
  actorId: string;
  actorType: "HUMAN" | "SYSTEM" | "SERVICE";
  authorityReference?: string;
}

export interface DecisionInput {
  type: DecisionType;
  title: string;
  description: string;
  rationale: string;
  actor: DecisionActor;
  outcome: DecisionOutcome;
  risk: DecisionRisk;
  policyReference: string;
  approvalReference?: string;
  evidenceReferences?: string[];
  relatedResourceId?: string;
  requiresHumanApproval: boolean;
  humanApprovalVerified?: boolean;
}

export interface DecisionRecord {
  id: string;
  sequence: number;
  type: DecisionType;
  title: string;
  description: string;
  rationale: string;
  actor: DecisionActor;
  outcome: DecisionOutcome;
  risk: DecisionRisk;
  policyReference: string;
  approvalReference?: string;
  evidenceReferences: string[];
  relatedResourceId?: string;
  requiresHumanApproval: boolean;
  humanApprovalVerified: boolean;
  timestamp: string;
  previousHash: string;
  decisionHash: string;
}

export interface DecisionAuthorization {
  actorId: string;
  authorizationReference: string;
  cryptographicallyVerified: boolean;
}

export interface DecisionQuery {
  type?: DecisionType;
  outcome?: DecisionOutcome;
  risk?: DecisionRisk;
  actorId?: string;
  resourceId?: string;
  from?: string;
  to?: string;
  limit?: number;
}

export interface DecisionIntegrityResult {
  valid: boolean;
  recordsChecked: number;
  invalidRecordIds: string[];
  errors: string[];
}

const GENESIS_HASH = "BEAST3_DECISION_GENESIS";

export class DecisionRecorder {
  private readonly decisions: DecisionRecord[] = [];
  private lastHash = GENESIS_HASH;

  recordDecision(input: DecisionInput): DecisionRecord {
    this.validateInput(input);

    if (
      input.requiresHumanApproval &&
      input.outcome === "APPROVED" &&
      !input.humanApprovalVerified
    ) {
      throw new Error(
        "Approval cannot be recorded without verified human approval."
      );
    }

    if (
      input.outcome === "APPROVED" &&
      input.risk === "CRITICAL"
    ) {
      throw new Error(
        "Critical-risk decisions require a separately authorized human governance process."
      );
    }

    const timestamp = new Date().toISOString();
    const sequence = this.decisions.length + 1;

    const decisionData = {
      id: randomUUID(),
      sequence,
      type: input.type,
      title: input.title,
      description: input.description,
      rationale: input.rationale,
      actor: { ...input.actor },
      outcome: input.outcome,
      risk: input.risk,
      policyReference: input.policyReference,
      approvalReference: input.approvalReference,
      evidenceReferences: [...(input.evidenceReferences ?? [])],
      relatedResourceId: input.relatedResourceId,
      requiresHumanApproval: input.requiresHumanApproval,
      humanApprovalVerified: input.humanApprovalVerified ?? false,
      timestamp,
      previousHash: this.lastHash
    };

    const decisionHash = this.hash(decisionData);

    const record: DecisionRecord = {
      ...decisionData,
      decisionHash
    };

    this.decisions.push(record);
    this.lastHash = decisionHash;

    return this.copyDecision(record);
  }

  recordOutcomeChange(
    decisionId: string,
    outcome: DecisionOutcome,
    authorization: DecisionAuthorization,
    reason: string
  ): DecisionRecord {
    this.requireAuthorization(authorization);

    if (!reason.trim()) {
      throw new Error("Outcome change reason is required.");
    }

    const existing = this.requireDecision(decisionId);

    if (
      existing.outcome === "CANCELLED" ||
      existing.outcome === "DENIED"
    ) {
      throw new Error(
        "Finalized decisions cannot be changed through this operation."
      );
    }

    return this.recordDecision({
      type: existing.type,
      title: `Outcome update: ${existing.title}`,
      description: `Outcome update for decision ${existing.id}.`,
      rationale: reason,
      actor: {
        actorId: authorization.actorId,
        actorType: "HUMAN",
        authorityReference: authorization.authorizationReference
      },
      outcome,
      risk: existing.risk,
      policyReference: existing.policyReference,
      approvalReference: existing.approvalReference,
      evidenceReferences: [
        ...existing.evidenceReferences,
        `PRIOR_DECISION:${existing.id}`
      ],
      relatedResourceId: existing.relatedResourceId,
      requiresHumanApproval: false
    });
  }

  getDecision(decisionId: string): DecisionRecord {
    return this.copyDecision(
      this.requireDecision(decisionId)
    );
  }

  query(query: DecisionQuery = {}): DecisionRecord[] {
    const from = query.from ? Date.parse(query.from) : undefined;
    const to = query.to ? Date.parse(query.to) : undefined;

    if (
      (query.from && Number.isNaN(from)) ||
      (query.to && Number.isNaN(to))
    ) {
      throw new Error("Invalid decision query date.");
    }

    if (
      from !== undefined &&
      to !== undefined &&
      from > to
    ) {
      throw new Error("Decision query start date exceeds end date.");
    }

    if (
      query.limit !== undefined &&
      (!Number.isInteger(query.limit) || query.limit < 1)
    ) {
      throw new Error("Decision query limit must be a positive integer.");
    }

    let results = this.decisions.filter((decision) => {
      if (query.type && decision.type !== query.type) {
        return false;
      }

      if (query.outcome && decision.outcome !== query.outcome) {
        return false;
      }

      if (query.risk && decision.risk !== query.risk) {
        return false;
      }

      if (query.actorId && decision.actor.actorId !== query.actorId) {
        return false;
      }

      if (
        query.resourceId &&
        decision.relatedResourceId !== query.resourceId
      ) {
        return false;
      }

      const timestamp = Date.parse(decision.timestamp);

      if (from !== undefined && timestamp < from) {
        return false;
      }

      if (to !== undefined && timestamp > to) {
        return false;
      }

      return true;
    });

    results = results.sort(
      (a, b) => b.sequence - a.sequence
    );

    if (query.limit !== undefined) {
      results = results.slice(0, query.limit);
    }

    return results.map((decision) => this.copyDecision(decision));
  }

  getStatistics(): {
    totalDecisions: number;
    approved: number;
    denied: number;
    deferred: number;
    escalated: number;
    recommended: number;
    cancelled: number;
    criticalRisk: number;
    requiringHumanApproval: number;
    currentChainHash: string;
  } {
    const decisions = this.decisions;

    return {
      totalDecisions: decisions.length,
      approved: this.countOutcome("APPROVED"),
      denied: this.countOutcome("DENIED"),
      deferred: this.countOutcome("DEFERRED"),
      escalated: this.countOutcome("ESCALATED"),
      recommended: this.countOutcome("RECOMMENDED"),
      cancelled: this.countOutcome("CANCELLED"),
      criticalRisk: decisions.filter(
        (item) => item.risk === "CRITICAL"
      ).length,
      requiringHumanApproval: decisions.filter(
        (item) => item.requiresHumanApproval
      ).length,
      currentChainHash: this.lastHash
    };
  }

  verifyIntegrity(): DecisionIntegrityResult {
    const errors: string[] = [];
    const invalidRecordIds: string[] = [];

    let previousHash = GENESIS_HASH;

    for (let index = 0; index < this.decisions.length; index++) {
      const decision = this.decisions[index];

      if (decision.sequence !== index + 1) {
        errors.push(`Invalid sequence: ${decision.id}`);
        invalidRecordIds.push(decision.id);
      }

      if (decision.previousHash !== previousHash) {
        errors.push(`Broken chain link: ${decision.id}`);
        invalidRecordIds.push(decision.id);
      }

      const { decisionHash, ...data } = decision;
      const expectedHash = this.hash(data);

      if (decisionHash !== expectedHash) {
        errors.push(`Decision hash mismatch: ${decision.id}`);
        invalidRecordIds.push(decision.id);
      }

      previousHash = decisionHash;
    }

    return {
      valid: errors.length === 0,
      recordsChecked: this.decisions.length,
      invalidRecordIds: [...new Set(invalidRecordIds)],
      errors
    };
  }

  exportDecisions(): DecisionRecord[] {
    return this.decisions.map(
      (decision) => this.copyDecision(decision)
    );
  }

  private countOutcome(outcome: DecisionOutcome): number {
    return this.decisions.filter(
      (decision) => decision.outcome === outcome
    ).length;
  }

  private validateInput(input: DecisionInput): void {
    if (
      !input.title.trim() ||
      !input.description.trim() ||
      !input.rationale.trim() ||
      !input.actor.actorId.trim() ||
      !input.policyReference.trim()
    ) {
      throw new Error("Required decision information is missing.");
    }

    if (
      input.evidenceReferences?.some(
        (reference) => !reference.trim()
      )
    ) {
      throw new Error("Evidence references cannot be empty.");
    }

    if (
      input.approvalReference &&
      !input.approvalReference.trim()
    ) {
      throw new Error("Approval reference cannot be empty.");
    }
  }

  private requireAuthorization(
    authorization: DecisionAuthorization
  ): void {
    if (
      !authorization.actorId?.trim() ||
      !authorization.authorizationReference?.trim() ||
      !authorization.cryptographicallyVerified
    ) {
      throw new Error("Verified decision authorization is required.");
    }
  }

  private requireDecision(decisionId: string): DecisionRecord {
    const decision = this.decisions.find(
      (item) => item.id === decisionId
    );

    if (!decision) {
      throw new Error(`Decision not found: ${decisionId}`);
    }

    return decision;
  }

  private copyDecision(decision: DecisionRecord): DecisionRecord {
    return {
      ...decision,
      actor: { ...decision.actor },
      evidenceReferences: [...decision.evidenceReferences]
    };
  }

  private hash(data: unknown): string {
    return createHash("sha256")
      .update(this.canonicalize(data))
      .digest("hex");
  }

  private canonicalize(value: unknown): string {
    if (value === null || typeof value !== "object") {
      return JSON.stringify(value);
    }

    if (Array.isArray(value)) {
      return `[${value.map((item) => this.canonicalize(item)).join(",")}]`;
    }

    const object = value as Record<string, unknown>;

    return `{${Object.keys(object)
      .sort()
      .map(
        (key) =>
          `${JSON.stringify(key)}:${this.canonicalize(object[key])}`
      )
      .join(",")}}`;
  }
}
