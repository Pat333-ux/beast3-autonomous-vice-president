
import {
  AutonomousVicePresident
} from "./vice-president";

import {
  ExecutiveAvailabilityMonitor
} from "./availability-monitor";

import {
  ExecutiveContinuityController
} from "./continuity-controller";

import {
  ExecutiveStatusManager
} from "./executive-status";

export interface ExecutiveDashboardSummary {
  organization: string;
  executiveSystem: string;
  systemStatus: string;
  systemHealth: string;
  humanExecutiveAvailability: string;
  continuityMode: string;
  canProcessDelegatedOperations: boolean;
  requiresHumanReview: boolean;
  totalDirectivesProcessed: number;
  approvedDirectives: number;
  rejectedDirectives: number;
  escalatedDirectives: number;
  monitorOnlyDirectives: number;
  activeRestrictions: string[];
  generatedAt: string;
}

export interface ExecutiveDashboardOptions {
  vicePresident: AutonomousVicePresident;
  statusManager: ExecutiveStatusManager;
  availabilityMonitor: ExecutiveAvailabilityMonitor;
  continuityController: ExecutiveContinuityController;
}

export class ExecutiveDashboard {
  private readonly vicePresident: AutonomousVicePresident;
  private readonly statusManager: ExecutiveStatusManager;
  private readonly availabilityMonitor: ExecutiveAvailabilityMonitor;
  private readonly continuityController: ExecutiveContinuityController;

  constructor(options: ExecutiveDashboardOptions) {
    this.vicePresident = options.vicePresident;
    this.statusManager = options.statusManager;
    this.availabilityMonitor = options.availabilityMonitor;
    this.continuityController = options.continuityController;
  }

  generateSummary(): ExecutiveDashboardSummary {
    const identity = this.vicePresident.getExecutiveIdentity();

    const systemStatus =
      this.statusManager.getCurrentStatus();

    const availability =
      this.availabilityMonitor.assessAvailability();

    const continuity =
      this.continuityController.assessContinuity();

    const decisions =
      this.vicePresident.getDecisionHistory();

    return {
      organization: identity.organizationName,
      executiveSystem: identity.executiveName,
      systemStatus: systemStatus.status,
      systemHealth: systemStatus.health,
      humanExecutiveAvailability: availability.availability,
      continuityMode: continuity.mode,
      canProcessDelegatedOperations:
        this.statusManager.canProcessDelegatedOperations() &&
        continuity.mode === "DELEGATED_OPERATIONS",
      requiresHumanReview: continuity.requiresHumanReview,
      totalDirectivesProcessed: decisions.length,
      approvedDirectives: decisions.filter(
        (item) => item.decision === "APPROVE"
      ).length,
      rejectedDirectives: decisions.filter(
        (item) => item.decision === "REJECT"
      ).length,
      escalatedDirectives: decisions.filter(
        (item) => item.decision === "ESCALATE"
      ).length,
      monitorOnlyDirectives: decisions.filter(
        (item) => item.decision === "MONITOR_ONLY"
      ).length,
      activeRestrictions: [
        ...new Set([
          ...systemStatus.restrictions,
          ...continuity.prohibitedOperations
        ])
      ],
      generatedAt: new Date().toISOString()
    };
  }

  generateOperationalBriefing(): string {
    const summary = this.generateSummary();

    return [
      "EXECUTIVE OPERATIONS BRIEFING",
      "--------------------------------",
      `Organization: ${summary.organization}`,
      `Executive System: ${summary.executiveSystem}`,
      `System Status: ${summary.systemStatus}`,
      `System Health: ${summary.systemHealth}`,
      `Human Executive Availability: ${summary.humanExecutiveAvailability}`,
      `Continuity Mode: ${summary.continuityMode}`,
      `Delegated Operations Eligible: ${summary.canProcessDelegatedOperations}`,
      `Human Review Required: ${summary.requiresHumanReview}`,
      "",
      "DIRECTIVE SUMMARY",
      `Total Processed: ${summary.totalDirectivesProcessed}`,
      `Approved: ${summary.approvedDirectives}`,
      `Rejected: ${summary.rejectedDirectives}`,
      `Escalated: ${summary.escalatedDirectives}`,
      `Monitor Only: ${summary.monitorOnlyDirectives}`,
      "",
      "ACTIVE RESTRICTIONS",
      ...summary.activeRestrictions.map(
        (restriction) => `- ${restriction}`
      ),
      "",
      `Generated: ${summary.generatedAt}`,
      "--------------------------------",
      "This briefing is a software-generated operational report.",
      "It does not establish legal authority or replace required human approvals."
    ].join("\n");
  }
}
