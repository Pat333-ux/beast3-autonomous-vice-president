
/**
 * BEAST System 3.0
 * Executive Decision Workflow Integration Tests
 *
 * Phase 7: Integration, Verification, and Production Hardening
 *
 * Tests the complete decision workflow using controlled test
 * dependencies and a real PostgreSQL decision ledger.
 *
 * Test framework: Vitest
 */

import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

import { Pool } from "pg";

import {
  PostgreSQLDecisionLedgerRepository,
} from "../../src/decisions/decision-ledger-repository";

import {
  PersistentDecisionLedger,
} from "../../src/decisions/persistent-decision-ledger";

import {
  DecisionAuthorizationRouter,
} from "../../src/decisions/authorization-router";

import {
  ExecutiveDecisionWorkflow,
} from "../../src/decisions/decision-workflow";

import type {
  AuthorityVerificationRequest,
  AuthorityVerificationService,
} from "../../src/decisions/authority-verification";

import type {
  DecisionEvidence,
  DecisionRecommendation,
} from "../../src/decisions/decision-types";

describe("ExecutiveDecisionWorkflow integration", () => {
  const databaseUrl = process.env.TEST_DATABASE_URL;

  if (!databaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL must point to a dedicated test database.",
    );
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    max: 5,
  });

  const repository = new PostgreSQLDecisionLedgerRepository(
    pool,
  );

  const testPrefix = `workflow-${Date.now()}`;

  let ledger: PersistentDecisionLedger;
  let router: DecisionAuthorizationRouter;
  let workflow: ExecutiveDecisionWorkflow;

  let nextId = 0;

  const authorizedReviewerId = "test-reviewer-001";

  const authorityVerification = {
    async verify(_request: AuthorityVerificationRequest) {
      return {
        authorized: true,
        principalId: authorizedReviewerId,
        status: "verified",
        reason: "Controlled integration test identity.",
      };
    },
  } as unknown as AuthorityVerificationService;

  beforeAll(async () => {
    await pool.query("SELECT 1");

    const result = await pool.query<{
      records_table: string | null;
      audit_table: string | null;
    }>(
      `
      SELECT
        to_regclass('public.decision_records') AS records_table,
        to_regclass('public.decision_audit_events') AS audit_table
      `,
    );

    expect(result.rows[0]?.records_table).not.toBeNull();
    expect(result.rows[0]?.audit_table).not.toBeNull();
  });

  beforeEach(async () => {
    await pool.query(
      `
      DELETE FROM decision_audit_events
      WHERE decision_id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    await pool.query(
      `
      DELETE FROM decision_records
      WHERE id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    nextId = 0;

    ledger = new PersistentDecisionLedger({
      repository,
      clock: () => new Date(),
      idGenerator: () => `audit-${testPrefix}-${++nextId}`,
    });

    router = new DecisionAuthorizationRouter();

    workflow = new ExecutiveDecisionWorkflow({
      ledger,
      router,
      authorityVerification,
      createDecisionId: () =>
        `${testPrefix}-decision-${nextId++}`,
    });
  });

  afterAll(async () => {
    await pool.query(
      `
      DELETE FROM decision_audit_events
      WHERE decision_id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    await pool.query(
      `
      DELETE FROM decision_records
      WHERE id LIKE $1
      `,
      [`${testPrefix}%`],
    );

    await pool.end();
  });

  async function createDecision() {
    const result = await workflow.submit({
      title: "Test resource coordination decision",
      description: "Integration test for executive review.",
      category: "resource_allocation",
      requestedBy: "test-requester",
    });

    expect(result.success).toBe(true);
    expect(result.data).toBeDefined();

    return result.data!;
  }

  async function prepareRecommendation(
    decisionId: string,
  ) {
    const review = await workflow.beginReview(
      decisionId,
      "test-reviewer-001",
    );

    expect(review.success).toBe(true);

    const evidence: DecisionEvidence = {
      id: "test-evidence-001",
      type: "report",
      reference: "TEST-RESOURCE-REPORT",
      description: "Controlled test evidence.",
      source: "integration-test",
      collectedAt: new Date().toISOString(),
      verified: true,
    };

    const evidenceResult = await workflow.reviewEvidence({
      decisionId,
      evidence: [evidence],
      reviewerId: "test-reviewer-001",
      reviewNotes: "Evidence checked for test purposes.",
    });

    expect(evidenceResult.success).toBe(true);

    const recommendation: DecisionRecommendation = {
      summary: "Proceed to human authorization review.",
      rationale: "Test recommendation based on supplied evidence.",
      supportingEvidenceIds: [evidence.id],
      identifiedRisks: [],
      limitations: [
        "This is a controlled integration test.",
      ],
      generatedAt: new Date().toISOString(),
      requiresHumanReview: true,
    };

    const recommendationResult =
      await workflow.submitRecommendation({
        decisionId,
        recommendation,
        generatedBy: "test-recommendation-engine",
      });

    expect(recommendationResult.success).toBe(true);
  }

  it("accepts a decision into persistent storage", async () => {
    const record = await createDecision();

    const retrieved = await ledger.getById(record.id);

    expect(retrieved.success).toBe(true);
    expect(retrieved.data?.status).toBe("received");
    expect(retrieved.data?.category).toBe("resource_allocation");
  });

  it("moves a decision into review", async () => {
    const record = await createDecision();

    const result = await workflow.beginReview(
      record.id,
      "test-reviewer-001",
    );

    expect(result.success).toBe(true);
    expect(result.data?.status).toBe("under_review");
  });

  it("rejects an invalid initial review transition", async () => {
    const record = await createDecision();

    const result = await workflow.beginReview(
      record.id,
      "test-reviewer-001",
    );

    expect(result.success).toBe(true);

    const secondAttempt = await workflow.beginReview(
      record.id,
      "test-reviewer-001",
    );

    expect(secondAttempt.success).toBe(false);
  });

  it("records evidence and prepares a recommendation", async () => {
    const record = await createDecision();

    await prepareRecommendation(record.id);

    const retrieved = await ledger.getById(record.id);

    expect(retrieved.data?.evidence).toHaveLength(1);
    expect(retrieved.data?.recommendation).toBeDefined();
    expect(retrieved.data?.status).toBe("recommendation_ready");
  });

  it("requires a recommendation before authorization", async () => {
    const record = await createDecision();

    const request: AuthorityVerificationRequest = {
      principalId: authorizedReviewerId,
    } as AuthorityVerificationRequest;

    const result = await workflow.requestAuthorization({
      decisionId: record.id,
      reviewers: [
        {
          reviewerId: authorizedReviewerId,
          role: "executive_officer",
        },
      ],
      requiredApprovals: 1,
      verification: request,
    });

    expect(result.success).toBe(false);
  });

  it("creates an authorization route after review", async () => {
    const record = await createDecision();

    await prepareRecommendation(record.id);

    const result = await workflow.requestAuthorization({
      decisionId: record.id,
      reviewers: [
        {
          reviewerId: authorizedReviewerId,
          role: "executive_officer",
        },
      ],
      requiredApprovals: 1,
      verification: {
        principalId: authorizedReviewerId,
      } as AuthorityVerificationRequest,
    });

    expect(result.success).toBe(true);
    expect(result.data?.status).toBe("awaiting_authorization");
    expect(result.data?.authorization.status).toBe("pending");
  });

  it("records a human approval after verification", async () => {
    const record = await createDecision();

    await prepareRecommendation(record.id);

    const routeResult = await workflow.requestAuthorization({
      decisionId: record.id,
      reviewers: [
        {
          reviewerId: authorizedReviewerId,
          role: "executive_officer",
        },
      ],
      requiredApprovals: 1,
      verification: {
        principalId: authorizedReviewerId,
      } as AuthorityVerificationRequest,
    });

    expect(routeResult.success).toBe(true);

    const route = await router.getRoutesForDecision(record.id);

    expect(route.success).toBe(true);
    expect(route.data).toHaveLength(1);

    const result = await workflow.completeAuthorization({
      decisionId: record.id,
      routeId: route.data![0].id,
      reviewerId: authorizedReviewerId,
      decision: "approved",
      comments: "Approved in controlled test.",
      authorizationReference: "TEST-AUTH-001",
      verification: {
        principalId: authorizedReviewerId,
      } as AuthorityVerificationRequest,
    });

    expect(result.success).toBe(true);
    expect(result.data?.status).toBe("approved");
    expect(result.data?.authorization.status).toBe("approved");
  });

  it("rejects an approval from a mismatched identity", async () => {
    const record = await createDecision();

    await prepareRecommendation(record.id);

    const routeResult = await workflow.requestAuthorization({
      decisionId: record.id,
      reviewers: [
        {
          reviewerId: authorizedReviewerId,
          role: "executive_officer",
        },
      ],
      requiredApprovals: 1,
      verification: {
        principalId: authorizedReviewerId,
      } as AuthorityVerificationRequest,
    });

    expect(routeResult.success).toBe(true);

    const routes = await router.getRoutesForDecision(record.id);

    const result = await workflow.completeAuthorization({
      decisionId: record.id,
      routeId: routes.data![0].id,
      reviewerId: "different-person",
      decision: "approved",
      comments: "Mismatched identity test.",
      verification: {
        principalId: authorizedReviewerId,
      } as AuthorityVerificationRequest,
    });

    expect(result.success).toBe(false);
  });

  it("does not treat a recommendation as approval", async () => {
    const record = await createDecision();

    await prepareRecommendation(record.id);

    const retrieved = await ledger.getById(record.id);

    expect(retrieved.data?.status).toBe("recommendation_ready");
    expect(retrieved.data?.authorization.status).toBe(
      "not_required",
    );
  });

  it("retains audit events throughout the workflow", async () => {
    const record = await createDecision();

    await workflow.beginReview(
      record.id,
      "test-reviewer-001",
    );

    const history = await ledger.getAuditHistory(record.id);

    expect(history.success).toBe(true);
    expect(history.data!.length).toBeGreaterThanOrEqual(2);
  });

  it("closes a decision without executing it", async () => {
    const record = await createDecision();

    const result = await workflow.close(
      record.id,
      "test-reviewer-001",
      "Controlled test closure.",
    );

    expect(result.success).toBe(true);
    expect(result.data?.status).toBe("closed");
  });
});
