
export type HumanAvailability =
  | "AVAILABLE"
  | "UNAVAILABLE"
  | "UNKNOWN"
  | "EMERGENCY";

export type AvailabilitySource =
  | "MANUAL_CONFIRMATION"
  | "SIGNED_HEARTBEAT"
  | "AUTHORIZED_DELEGATE"
  | "SYSTEM_TIMEOUT";

export interface AvailabilityRecord {
  executiveId: string;
  availability: HumanAvailability;
  source: AvailabilitySource;
  recordedAt: string;
  expiresAt: string;
  reason: string;
}

export interface AvailabilityMonitorOptions {
  executiveId: string;
  heartbeatTimeoutMs?: number;
  maximumConfirmationAgeMs?: number;
}

export interface AvailabilityAssessment {
  executiveId: string;
  availability: HumanAvailability;
  delegatedOperationsAllowed: boolean;
  requiresHumanReview: boolean;
  reason: string;
  assessedAt: string;
}

export class ExecutiveAvailabilityMonitor {
  private readonly executiveId: string;
  private readonly heartbeatTimeoutMs: number;
  private readonly maximumConfirmationAgeMs: number;

  private latestRecord?: AvailabilityRecord;

  private readonly history: AvailabilityRecord[] = [];

  constructor(options: AvailabilityMonitorOptions) {
    if (!options.executiveId?.trim()) {
      throw new Error("Executive ID is required.");
    }

    this.executiveId = options.executiveId;

    this.heartbeatTimeoutMs =
      options.heartbeatTimeoutMs ?? 5 * 60 * 1000;

    this.maximumConfirmationAgeMs =
      options.maximumConfirmationAgeMs ?? 30 * 60 * 1000;

    if (
      this.heartbeatTimeoutMs <= 0 ||
      this.maximumConfirmationAgeMs <= 0
    ) {
      throw new Error("Availability timeouts must be positive.");
    }
  }

  recordAvailability(
    availability: HumanAvailability,
    source: AvailabilitySource,
    reason: string,
    validityMs = this.maximumConfirmationAgeMs
  ): AvailabilityRecord {
    if (!reason.trim()) {
      throw new Error("Availability reason is required.");
    }

    if (!Number.isFinite(validityMs) || validityMs <= 0) {
      throw new Error("Availability validity must be positive.");
    }

    const now = Date.now();

    const record: AvailabilityRecord = {
      executiveId: this.executiveId,
      availability,
      source,
      recordedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + validityMs).toISOString(),
      reason
    };

    this.latestRecord = record;
    this.history.push(record);

    return { ...record };
  }

  assessAvailability(): AvailabilityAssessment {
    const now = Date.now();

    if (!this.latestRecord) {
      return this.assessment(
        "UNKNOWN",
        false,
        true,
        "No verified availability record exists."
      );
    }

    const recordedAt = Date.parse(
      this.latestRecord.recordedAt
    );

    const expiresAt = Date.parse(
      this.latestRecord.expiresAt
    );

    if (
      !Number.isFinite(recordedAt) ||
      !Number.isFinite(expiresAt) ||
      now > expiresAt ||
      now - recordedAt > this.maximumConfirmationAgeMs
    ) {
      return this.assessment(
        "UNKNOWN",
        false,
        true,
        "Availability confirmation has expired."
      );
    }

    if (
      this.latestRecord.source === "SYSTEM_TIMEOUT" &&
      now - recordedAt >= this.heartbeatTimeoutMs
    ) {
      return this.assessment(
        "UNKNOWN",
        false,
        true,
        "Executive heartbeat timed out."
      );
    }

    const availability = this.latestRecord.availability;

    if (availability === "AVAILABLE") {
      return this.assessment(
        "AVAILABLE",
        false,
        false,
        "Executive availability is confirmed. Delegated operations remain subject to their own authorization rules."
      );
    }

    if (availability === "UNAVAILABLE") {
      return this.assessment(
        "UNAVAILABLE",
        true,
        false,
        "Executive unavailability is confirmed. Only explicitly delegated and permitted operations may proceed."
      );
    }

    if (availability === "EMERGENCY") {
      return this.assessment(
        "EMERGENCY",
        false,
        true,
        "Emergency status requires human intervention and emergency protocol review."
      );
    }

    return this.assessment(
      "UNKNOWN",
      false,
      true,
      "Executive availability cannot be established."
    );
  }

  getHistory(): AvailabilityRecord[] {
    return this.history.map((record) => ({ ...record }));
  }

  clearAvailability(
    authorizedActorId: string,
    reason: string
  ): void {
    if (!authorizedActorId.trim() || !reason.trim()) {
      throw new Error(
        "Authorized actor and reason are required."
      );
    }

    this.latestRecord = undefined;
  }

  private assessment(
    availability: HumanAvailability,
    delegatedOperationsAllowed: boolean,
    requiresHumanReview: boolean,
    reason: string
  ): AvailabilityAssessment {
    return {
      executiveId: this.executiveId,
      availability,
      delegatedOperationsAllowed,
      requiresHumanReview,
      reason,
      assessedAt: new Date().toISOString()
    };
  }
}
