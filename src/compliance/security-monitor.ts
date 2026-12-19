
import { createHash, randomUUID } from "node:crypto";

export type SecurityEventType =
  | "AUTHENTICATION_FAILURE"
  | "UNAUTHORIZED_ACCESS"
  | "PRIVILEGE_CHANGE"
  | "CONFIGURATION_CHANGE"
  | "SIGNATURE_FAILURE"
  | "REPLAY_ATTEMPT"
  | "SUSPICIOUS_API_ACTIVITY"
  | "DATA_EXPORT"
  | "SERVICE_ANOMALY"
  | "UNKNOWN";

export type SecuritySeverity =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type SecurityStatus =
  | "NEW"
  | "UNDER_REVIEW"
  | "ESCALATED"
  | "RESOLVED"
  | "FALSE_POSITIVE";

export interface SecurityEventInput {
  type: SecurityEventType;
  actorId?: string;
  source: string;
  description: string;
  occurredAt?: string;
  resourceReference?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface SecurityEvent {
  id: string;
  type: SecurityEventType;
  severity: SecuritySeverity;
  status: SecurityStatus;
  actorId?: string;
  source: string;
  description: string;
  occurredAt: string;
  recordedAt: string;
  resourceReference?: string;
  metadata: Record<string, string | number | boolean>;
  eventHash: string;
}

export interface SecurityAlert {
  id: string;
  eventId: string;
  severity: SecuritySeverity;
  message: string;
  createdAt: string;
  acknowledged: boolean;
  acknowledgedBy?: string;
}

export interface SecurityAuthorization {
  actorId: string;
  authorizationReference: string;
  cryptographicallyVerified: boolean;
}

const SEVERITY_ORDER: Record<SecuritySeverity, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4
};

const EVENT_SEVERITY: Record<
  SecurityEventType,
  SecuritySeverity
> = {
  AUTHENTICATION_FAILURE: "MEDIUM",
  UNAUTHORIZED_ACCESS: "HIGH",
  PRIVILEGE_CHANGE: "HIGH",
  CONFIGURATION_CHANGE: "MEDIUM",
  SIGNATURE_FAILURE: "HIGH",
  REPLAY_ATTEMPT: "HIGH",
  SUSPICIOUS_API_ACTIVITY: "MEDIUM",
  DATA_EXPORT: "HIGH",
  SERVICE_ANOMALY: "MEDIUM",
  UNKNOWN: "LOW"
};

export class SecurityMonitor {
  private readonly events = new Map<string, SecurityEvent>();
  private readonly alerts = new Map<string, SecurityAlert>();

  private readonly failedAuthenticationCounts =
    new Map<string, number>();

  private readonly recentActorEvents =
    new Map<string, number>();

  private readonly maximumAuthenticationFailures = 5;
  private readonly maximumEventsPerActor = 30;
  private readonly observationWindowMs = 5 * 60 * 1000;

  recordEvent(input: SecurityEventInput): SecurityEvent {
    if (
      !input.source.trim() ||
      !input.description.trim()
    ) {
      throw new Error("Security event source and description are required.");
    }

    const occurredAt = input.occurredAt ?? new Date().toISOString();

    if (Number.isNaN(Date.parse(occurredAt))) {
      throw new Error("Security event timestamp is invalid.");
    }

    const severity = this.calculateSeverity(input);
    const recordedAt = new Date().toISOString();

    const eventData = {
      id: randomUUID(),
      type: input.type,
      severity,
      status: "NEW" as SecurityStatus,
      actorId: input.actorId,
      source: input.source,
      description: input.description,
      occurredAt,
      recordedAt,
      resourceReference: input.resourceReference,
      metadata: { ...(input.metadata ?? {}) }
    };

    const event: SecurityEvent = {
      ...eventData,
      eventHash: createHash("sha256")
        .update(JSON.stringify(eventData))
        .digest("hex")
    };

    this.events.set(event.id, event);

    this.evaluatePatterns(event);

    if (
      severity === "HIGH" ||
      severity === "CRITICAL"
    ) {
      this.createAlert(
        event,
        `Security event requires review: ${event.type}`
      );
    }

    return this.copyEvent(event);
  }

  private calculateSeverity(
    input: SecurityEventInput
  ): SecuritySeverity {
    let severity = EVENT_SEVERITY[input.type];

    if (
      input.type === "UNAUTHORIZED_ACCESS" ||
      input.type === "SIGNATURE_FAILURE" ||
      input.type === "REPLAY_ATTEMPT"
    ) {
      severity = "HIGH";
    }

    if (
      input.metadata?.criticalResource === true ||
      input.metadata?.productionSystem === true
    ) {
      severity = "CRITICAL";
    }

    return severity;
  }

  private evaluatePatterns(event: SecurityEvent): void {
    if (!event.actorId) {
      return;
    }

    const actorId = event.actorId;

    if (event.type === "AUTHENTICATION_FAILURE") {
      const count =
        (this.failedAuthenticationCounts.get(actorId) ?? 0) + 1;

      this.failedAuthenticationCounts.set(actorId, count);

      if (count >= this.maximumAuthenticationFailures) {
        this.createAlert(
          event,
          `Repeated authentication failures detected for actor ${actorId}`,
          "CRITICAL"
        );
      }
    }

    const now = Date.parse(event.recordedAt);
    const previous =
      this.recentActorEvents.get(actorId) ?? now;

    const recentEvents = [...this.events.values()].filter(
      (item) =>
        item.actorId === actorId &&
        now - Date.parse(item.recordedAt) <=
          this.observationWindowMs
    ).length;

    this.recentActorEvents.set(actorId, now);

    if (recentEvents >= this.maximumEventsPerActor) {
      this.createAlert(
        event,
        `High event volume detected for actor ${actorId}`,
        "HIGH"
      );
    }

    if (now < previous) {
      this.createAlert(
        event,
        "Unexpected event timestamp sequence detected",
        "MEDIUM"
      );
    }
  }

  private createAlert(
    event: SecurityEvent,
    message: string,
    overrideSeverity?: SecuritySeverity
  ): SecurityAlert {
    const alert: SecurityAlert = {
      id: randomUUID(),
      eventId: event.id,
      severity: overrideSeverity ?? event.severity,
      message,
      createdAt: new Date().toISOString(),
      acknowledged: false
    };

    this.alerts.set(alert.id, alert);

    return { ...alert };
  }

  acknowledgeAlert(
    alertId: string,
    authorization: SecurityAuthorization
  ): SecurityAlert {
    this.requireAuthorization(authorization);

    const alert = this.alerts.get(alertId);

    if (!alert) {
      throw new Error(`Security alert not found: ${alertId}`);
    }

    if (alert.acknowledged) {
      throw new Error("Security alert has already been acknowledged.");
    }

    alert.acknowledged = true;
    alert.acknowledgedBy = authorization.actorId;

    return { ...alert };
  }

  updateEventStatus(
    eventId: string,
    status: SecurityStatus,
    authorization: SecurityAuthorization
  ): SecurityEvent {
    this.requireAuthorization(authorization);

    const event = this.events.get(eventId);

    if (!event) {
      throw new Error(`Security event not found: ${eventId}`);
    }

    if (
      event.status === "RESOLVED" ||
      event.status === "FALSE_POSITIVE"
    ) {
      throw new Error("Finalized security events cannot be modified.");
    }

    event.status = status;

    return this.copyEvent(event);
  }

  getEvent(eventId: string): SecurityEvent {
    const event = this.events.get(eventId);

    if (!event) {
      throw new Error(`Security event not found: ${eventId}`);
    }

    return this.copyEvent(event);
  }

  getEvents(): SecurityEvent[] {
    return [...this.events.values()]
      .sort(
        (a, b) =>
          SEVERITY_ORDER[b.severity] -
          SEVERITY_ORDER[a.severity] ||
          Date.parse(b.recordedAt) - Date.parse(a.recordedAt)
      )
      .map((event) => this.copyEvent(event));
  }

  getAlerts(): SecurityAlert[] {
    return [...this.alerts.values()]
      .sort(
        (a, b) =>
          SEVERITY_ORDER[b.severity] -
          SEVERITY_ORDER[a.severity] ||
          Date.parse(b.createdAt) - Date.parse(a.createdAt)
      )
      .map((alert) => ({ ...alert }));
  }

  getUnacknowledgedAlerts(): SecurityAlert[] {
    return this.getAlerts().filter(
      (alert) => !alert.acknowledged
    );
  }

  getSecuritySummary(): {
    totalEvents: number;
    criticalEvents: number;
    highSeverityEvents: number;
    openAlerts: number;
    unresolvedEvents: number;
  } {
    const events = [...this.events.values()];

    return {
      totalEvents: events.length,
      criticalEvents: events.filter(
        (event) => event.severity === "CRITICAL"
      ).length,
      highSeverityEvents: events.filter(
        (event) => event.severity === "HIGH"
      ).length,
      openAlerts: this.getUnacknowledgedAlerts().length,
      unresolvedEvents: events.filter(
        (event) =>
          event.status !== "RESOLVED" &&
          event.status !== "FALSE_POSITIVE"
      ).length
    };
  }

  private requireAuthorization(
    authorization: SecurityAuthorization
  ): void {
    if (
      !authorization.actorId?.trim() ||
      !authorization.authorizationReference?.trim() ||
      !authorization.cryptographicallyVerified
    ) {
      throw new Error("Verified security authorization is required.");
    }
  }

  private copyEvent(event: SecurityEvent): SecurityEvent {
    return {
      ...event,
      metadata: { ...event.metadata }
    };
  }
}
