
/**
 * BEAST System 3.0
 * Authorization Router Unit Tests
 *
 * Phase 7: Integration, Verification, and Production Hardening
 *
 * Tests reviewer routing, approval thresholds, duplicate reviews,
 * rejection, returned decisions, and route cancellation.
 *
 * Test framework: Vitest
 */

import { beforeEach, describe, expect, it } from "vitest";

import {
  DecisionAuthorizationRouter,
} from "../../src/decisions/authorization-router";

describe("DecisionAuthorizationRouter", () => {
  let router: DecisionAuthorizationRouter;

  beforeEach(() => {
    router = new DecisionAuthorizationRouter();
  });

  const reviewers = [
    {
      reviewerId: "officer-001",
      role: "executive_officer",
    },
    {
      reviewerId: "officer-002",
      role: "governance_officer",
    },
    {
      reviewerId: "officer-003",
      role: "compliance_officer",
    },
  ];

  async function createRoute(
    requiredApprovals = 2,
  ) {
    return router.createRoute({
      decisionId: "decision-001",
      reviewers,
      requiredApprovals,
    });
  }

  describe("createRoute", () => {
    it("creates an authorization route", async () => {
      const result = await createRoute();

      expect(result.success).toBe(true);
      expect(result.data).toBeDefined();
      expect(result.data?.decisionId).toBe("decision-001");
      expect(result.data?.status).toBe("pending");
      expect(result.data?.requiredApprovals).toBe(2);
      expect(result.data?.reviews).toHaveLength(0);
    });

    it("rejects an empty decision identifier", async () => {
      const result = await router.createRoute({
        decisionId: "",
        reviewers,
        requiredApprovals: 2,
      });

      expect(result.success).toBe(false);
    });

    it("rejects a route without reviewers", async () => {
      const result = await router.createRoute({
        decisionId: "decision-001",
        reviewers: [],
        requiredApprovals: 1,
      });

      expect(result.success).toBe(false);
    });

    it("rejects an approval threshold greater than reviewer count", async () => {
      const result = await router.createRoute({
        decisionId: "decision-001",
        reviewers,
        requiredApprovals: 4,
      });

      expect(result.success).toBe(false);
    });

    it("rejects an approval threshold below one", async () => {
      const result = await router.createRoute({
        decisionId: "decision-001",
        reviewers,
        requiredApprovals: 0,
      });

      expect(result.success).toBe(false);
    });

    it("rejects duplicate reviewer identities", async () => {
      const result = await router.createRoute({
        decisionId: "decision-001",
        reviewers: [
          reviewers[0],
          reviewers[0],
        ],
        requiredApprovals: 1,
      });

      expect(result.success).toBe(false);
    });
  });

  describe("recordReview", () => {
    it("records an approval while the threshold is pending", async () => {
      const route = await createRoute();

      expect(route.data).toBeDefined();

      const result = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "approved",
        comments: "Reviewed and approved.",
        authorizationReference: "AUTH-001",
      });

      expect(result.success).toBe(true);
      expect(result.data?.status).toBe("pending");
      expect(result.data?.reviews).toHaveLength(1);
    });

    it("marks the route approved when the threshold is reached", async () => {
      const route = await createRoute();

      const first = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "approved",
        comments: "First approval.",
      });

      expect(first.success).toBe(true);
      expect(first.data?.status).toBe("pending");

      const second = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-002",
        decision: "approved",
        comments: "Second approval.",
      });

      expect(second.success).toBe(true);
      expect(second.data?.status).toBe("approved");
    });

    it("rejects a reviewer who is not assigned to the route", async () => {
      const route = await createRoute();

      const result = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "unauthorized-person",
        decision: "approved",
        comments: "Attempted approval.",
      });

      expect(result.success).toBe(false);
    });

    it("rejects a duplicate review by the same reviewer", async () => {
      const route = await createRoute();

      await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "approved",
        comments: "First review.",
      });

      const duplicate = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "approved",
        comments: "Duplicate review.",
      });

      expect(duplicate.success).toBe(false);
    });

    it("marks the route rejected after a rejection", async () => {
      const route = await createRoute();

      const result = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "rejected",
        comments: "Insufficient supporting evidence.",
      });

      expect(result.success).toBe(true);
      expect(result.data?.status).toBe("rejected");
    });

    it("marks the route returned after a return decision", async () => {
      const route = await createRoute();

      const result = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "returned",
        comments: "Additional documentation required.",
      });

      expect(result.success).toBe(true);
      expect(result.data?.status).toBe("returned");
    });

    it("rejects reviews on a completed route", async () => {
      const route = await createRoute(1);

      await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "approved",
        comments: "Approved.",
      });

      const laterReview = await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-002",
        decision: "approved",
        comments: "Late approval.",
      });

      expect(laterReview.success).toBe(false);
    });

    it("rejects a review for an unknown route", async () => {
      const result = await router.recordReview({
        routeId: "missing-route",
        reviewerId: "officer-001",
        decision: "approved",
        comments: "Approval attempt.",
      });

      expect(result.success).toBe(false);
    });
  });

  describe("route retrieval", () => {
    it("retrieves an existing route", async () => {
      const created = await createRoute();

      const result = await router.getRoute(created.data!.id);

      expect(result.success).toBe(true);
      expect(result.data?.id).toBe(created.data!.id);
    });

    it("returns routes for a decision", async () => {
      await createRoute();

      const result = await router.getRoutesForDecision(
        "decision-001",
      );

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(1);
    });

    it("returns an empty list for a decision without routes", async () => {
      const result = await router.getRoutesForDecision(
        "decision-without-routes",
      );

      expect(result.success).toBe(true);
      expect(result.data).toHaveLength(0);
    });
  });

  describe("cancelRoute", () => {
    it("cancels a pending route", async () => {
      const route = await createRoute();

      const result = await router.cancelRoute(route.data!.id);

      expect(result.success).toBe(true);
      expect(result.data?.status).toBe("cancelled");
    });

    it("rejects cancellation of an already completed route", async () => {
      const route = await createRoute(1);

      await router.recordReview({
        routeId: route.data!.id,
        reviewerId: "officer-001",
        decision: "approved",
        comments: "Approved.",
      });

      const result = await router.cancelRoute(route.data!.id);

      expect(result.success).toBe(false);
    });
  });
});
