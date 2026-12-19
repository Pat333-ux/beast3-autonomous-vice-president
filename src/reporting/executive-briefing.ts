
import { createHash, randomUUID } from "node:crypto";

export type BriefingPriority = "ROUTINE" | "IMPORTANT" | "URGENT" | "CRITICAL";

export interface BriefingMetric {
  name: string;
  value: number;
  unit: string;
  status: "NORMAL" | "WARNING" | "CRITICAL" | "UNKNOWN";
  sourceReference: string;
}

export interface BriefingItem {
  id: string;
  title: string;
  description: string;
  priority: BriefingPriority;
  category:
    | "GOVERNANCE"
    | "OPERATIONS"
    | "APPROVALS"
    | "FINANCE"
    | "PROGRAMS"
    | "COMPLIANCE"
    | "SECURITY"
    | "AUDIT";
  requiresHumanDecision: boolean;
  recommendation?: string;
  sourceReference: string;
  createdAt: string;
}

export interface ExecutiveBriefingInput {
  reportingPeriod: {
    start: string;
    end: string;
  };
  preparedBy: string;
  organization: string;
  systemStatus: "OPERATIONAL" | "DEGRADED" | "UNAVAILABLE" | "UNKNOWN";
  metrics: BriefingMetric[];
  items: BriefingItem[];
  pendingHumanDecisions: number;
  unresolvedCriticalIncidents: number;
  auditIntegrityVerified: boolean;
  generatedFromVerifiedSources: boolean;
}

export interface ExecutiveBriefing {
  briefingId: string;
  generatedAt: string;
  organization: string;
  preparedBy: string;
  reportingPeriod: {
    start: string;
    end: string;
  };
  executiveStatus: "NORMAL" | "ATTENTION_REQUIRED" | "CRITICAL";
  systemStatus: ExecutiveBriefingInput["systemStatus"];
  executiveSummary: string;
  metrics: BriefingMetric[];
  decisionQueue: BriefingItem[];
  priorityItems: BriefingItem[];
  categorySummary: Record<string, number>;
  recommendedActions: string[];
  safeguards: {
    humanDecisionsRemainHumanControlled: true;
    financialTransactionsNotAuthorized: true;
    legalCommitmentsNotAuthorized: true;
    briefingDoesNotEstablishOfficerAuthority: true;
    sourceVerificationRequired: true;
  };
  sourceIntegrity: {
    auditIntegrityVerified: boolean;
    generatedFromVerifiedSources: boolean;
  };
  briefingHash: string;
}

export class ExecutiveBriefingGenerator {
  generate(input: ExecutiveBriefingInput): ExecutiveBriefing {
    this.validate(input);

    const metrics = input.metrics.map((metric) => ({ ...metric }));

    const items = input.items
      .map((item) => ({ ...item }))
      .sort((a, b) => {
        const priorityOrder: Record<BriefingPriority, number> = {
          CRITICAL: 4,
          URGENT: 3,
          IMPORTANT: 2,
          ROUTINE: 1,
        };

        return (
          priorityOrder[b.priority] - priorityOrder[a.priority] ||
          Date.parse(a.createdAt) - Date.parse(b.createdAt)
        );
      });

    const decisionQueue = items.filter(
      (item) => item.requiresHumanDecision
    );

    const priorityItems = items.filter(
      (item) =>
        item.priority === "CRITICAL" ||
        item.priority === "URGENT"
    );

    const categorySummary: Record<string, number> = {};

    for (const item of items) {
      categorySummary[item.category] =
        (categorySummary[item.category] ?? 0) + 1;
    }

    const recommendedActions = this.recommendActions(
      input,
      items
    );

    const executiveStatus = this.determineStatus(
      input,
      items
    );

    const executiveSummary = this.createSummary(
      input,
      items,
      decisionQueue,
      priorityItems
    );

    const briefingId = `BRF-${randomUUID()}`;
    const generatedAt = new Date().toISOString();

    const briefingWithoutHash = {
      briefingId,
      generatedAt,
      organization: input.organization,
      preparedBy: input.preparedBy,
      reportingPeriod: { ...input.reportingPeriod },
      executiveStatus,
      systemStatus: input.systemStatus,
      executiveSummary,
      metrics,
      decisionQueue,
      priorityItems,
      categorySummary,
      recommendedActions,
      safeguards: {
        humanDecisionsRemainHumanControlled: true as const,
        financialTransactionsNotAuthorized: true as const,
        legalCommitmentsNotAuthorized: true as const,
        briefingDoesNotEstablishOfficerAuthority: true as const,
        sourceVerificationRequired: true as const,
      },
      sourceIntegrity: {
        auditIntegrityVerified: input.auditIntegrityVerified,
        generatedFromVerifiedSources: input.generatedFromVerifiedSources,
      },
    };

    const briefingHash = createHash("sha256")
      .update(JSON.stringify(briefingWithoutHash))
      .digest("hex");

    return {
      ...briefingWithoutHash,
      briefingHash,
    };
  }

  private validate(input: ExecutiveBriefingInput): void {
    if (!input || typeof input !== "object") {
      throw new Error("Executive briefing input is required.");
    }

    if (!input.organization?.trim()) {
      throw new Error("Organization name is required.");
    }

    if (!input.preparedBy?.trim()) {
      throw new Error("Briefing preparer identity is required.");
    }

    const start = Date.parse(input.reportingPeriod?.start);
    const end = Date.parse(input.reportingPeriod?.end);

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start > end
    ) {
      throw new Error("Invalid briefing reporting period.");
    }

    if (
      !Number.isSafeInteger(input.pendingHumanDecisions) ||
      input.pendingHumanDecisions < 0 ||
      !Number.isSafeInteger(input.unresolvedCriticalIncidents) ||
      input.unresolvedCriticalIncidents < 0
    ) {
      throw new Error("Invalid briefing decision or incident count.");
    }

    if (!Array.isArray(input.metrics) || !Array.isArray(input.items)) {
      throw new Error("Metrics and briefing items must be arrays.");
    }

    for (const metric of input.metrics) {
      if (
        !metric.name?.trim() ||
        !metric.unit?.trim() ||
        !metric.sourceReference?.trim() ||
        !Number.isFinite(metric.value)
      ) {
        throw new Error("Invalid briefing metric.");
      }
    }

    const itemIds = new Set<string>();

    for (const item of input.items) {
      if (
        !item.id?.trim() ||
        !item.title?.trim() ||
        !item.description?.trim() ||
        !item.sourceReference?.trim() ||
        !Number.isFinite(Date.parse(item.createdAt))
      ) {
        throw new Error("Invalid executive briefing item.");
      }

      if (itemIds.has(item.id)) {
        throw new Error("Duplicate executive briefing item ID.");
      }

      itemIds.add(item.id);
    }
  }

  private determineStatus(
    input: ExecutiveBriefingInput,
    items: BriefingItem[]
  ): ExecutiveBriefing["executiveStatus"] {
    const hasCriticalItem = items.some(
      (item) => item.priority === "CRITICAL"
    );

    const hasCriticalMetric = input.metrics.some(
      (metric) => metric.status === "CRITICAL"
    );

    if (
      hasCriticalItem ||
      hasCriticalMetric ||
      input.unresolvedCriticalIncidents > 0 ||
      !input.auditIntegrityVerified ||
      !input.generatedFromVerifiedSources ||
      input.systemStatus === "UNAVAILABLE"
    ) {
      return "CRITICAL";
    }

    const hasWarning = items.some(
      (item) =>
        item.priority === "URGENT" ||
        item.priority === "IMPORTANT"
    );

    const hasWarningMetric = input.metrics.some(
      (metric) =>
        metric.status === "WARNING" ||
        metric.status === "UNKNOWN"
    );

    if (
      hasWarning ||
      hasWarningMetric ||
      input.pendingHumanDecisions > 0 ||
      input.systemStatus === "DEGRADED" ||
      input.systemStatus === "UNKNOWN"
    ) {
      return "ATTENTION_REQUIRED";
    }

    return "NORMAL";
  }

  private createSummary(
    input: ExecutiveBriefingInput,
    items: BriefingItem[],
    decisionQueue: BriefingItem[],
    priorityItems: BriefingItem[]
  ): string {
    return [
      `${input.organization} executive briefing.`,
      `System status: ${input.systemStatus}.`,
      `Recorded briefing items: ${items.length}.`,
      `Urgent or critical items: ${priorityItems.length}.`,
      `Items awaiting human decisions: ${decisionQueue.length}.`,
      `Pending human decisions reported by source: ${input.pendingHumanDecisions}.`,
      `Unresolved critical incidents: ${input.unresolvedCriticalIncidents}.`,
      `Audit integrity verified: ${input.auditIntegrityVerified}.`,
      `Source verification reported: ${input.generatedFromVerifiedSources}.`,
    ].join(" ");
  }

  private recommendActions(
    input: ExecutiveBriefingInput,
    items: BriefingItem[]
  ): string[] {
    const actions: string[] = [];

    if (!input.auditIntegrityVerified) {
      actions.push(
        "Pause reliance on affected audit records and request independent integrity verification."
      );
    }

    if (!input.generatedFromVerifiedSources) {
      actions.push(
        "Verify the origin and accuracy of briefing data before making executive decisions."
      );
    }

    if (input.unresolvedCriticalIncidents > 0) {
      actions.push(
        "Escalate unresolved critical incidents to the authorized human governing officer."
      );
    }

    if (input.pendingHumanDecisions > 0) {
      actions.push(
        "Review the human decision queue and assign authorized reviewers."
      );
    }

    if (input.systemStatus !== "OPERATIONAL") {
      actions.push(
        "Review system availability and activate the documented incident-response process if required."
      );
    }

    for (const item of items) {
      if (
        item.priority === "CRITICAL" &&
        item.recommendation
      ) {
        actions.push(
          `Critical item ${item.id}: ${item.recommendation}`
        );
      }
    }

    if (actions.length === 0) {
      actions.push(
        "Continue routine monitoring and preserve the briefing and its source references for audit review."
      );
    }

    return [...new Set(actions)];
  }
}
