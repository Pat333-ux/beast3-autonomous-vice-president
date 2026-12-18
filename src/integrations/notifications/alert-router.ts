
export type AlertSeverity =
  | "INFO"
  | "WARNING"
  | "HIGH"
  | "CRITICAL";

export type AlertCategory =
  | "OPERATIONS"
  | "SECURITY"
  | "GOVERNANCE"
  | "APPROVAL"
  | "COMPLIANCE"
  | "INTEGRATION"
  | "EMERGENCY";

export interface Alert {
  id: string;
  title: string;
  message: string;
  severity: AlertSeverity;
  category: AlertCategory;
  source: string;
  createdAt: string;
  metadata?: Record<string, string>;
}

export interface AlertDestination {
  id: string;
  name: string;
  enabled: boolean;
  minimumSeverity: AlertSeverity;
  categories: AlertCategory[];
  channel: "EMAIL" | "WEBHOOK";
}

export interface AlertDeliveryResult {
  alertId: string;
  destinationId: string;
  delivered: boolean;
  attemptedAt: string;
  error?: string;
}

export interface AlertDeliveryAdapter {
  send(
    destination: AlertDestination,
    alert: Alert
  ): Promise<void>;
}

const severityRank: Record<AlertSeverity, number> = {
  INFO: 1,
  WARNING: 2,
  HIGH: 3,
  CRITICAL: 4
};

export class AlertRouter {
  private destinations = new Map<
    string,
    AlertDestination
  >();

  private deliveryHistory: AlertDeliveryResult[] = [];

  constructor(
    private readonly adapter: AlertDeliveryAdapter,
    private readonly maximumHistory = 5000
  ) {
    if (
      !Number.isInteger(maximumHistory) ||
      maximumHistory < 1
    ) {
      throw new Error(
        "Maximum history must be a positive integer."
      );
    }
  }

  registerDestination(
    destination: AlertDestination
  ): void {
    if (
      !destination.id.trim() ||
      !destination.name.trim()
    ) {
      throw new Error(
        "Destination ID and name are required."
      );
    }

    this.destinations.set(
      destination.id,
      structuredClone(destination)
    );
  }

  removeDestination(id: string): boolean {
    return this.destinations.delete(id);
  }

  getDestinations(): AlertDestination[] {
    return Array.from(
      this.destinations.values()
    ).map((destination) =>
      structuredClone(destination)
    );
  }

  private matches(
    destination: AlertDestination,
    alert: Alert
  ): boolean {
    if (!destination.enabled) {
      return false;
    }

    if (
      severityRank[alert.severity] <
      severityRank[destination.minimumSeverity]
    ) {
      return false;
    }

    return destination.categories.includes(
      alert.category
    );
  }

  async route(
    alert: Alert
  ): Promise<AlertDeliveryResult[]> {
    this.validateAlert(alert);

    const matchingDestinations = Array.from(
      this.destinations.values()
    ).filter((destination) =>
      this.matches(destination, alert)
    );

    const results = await Promise.all(
      matchingDestinations.map(async (destination) => {
        const attemptedAt = new Date().toISOString();

        try {
          await this.adapter.send(
            structuredClone(destination),
            structuredClone(alert)
          );

          return {
            alertId: alert.id,
            destinationId: destination.id,
            delivered: true,
            attemptedAt
          };
        } catch (error) {
          return {
            alertId: alert.id,
            destinationId: destination.id,
            delivered: false,
            attemptedAt,
            error:
              error instanceof Error
                ? error.message
                : "Unknown delivery error."
          };
        }
      })
    );

    this.recordResults(results);

    return results;
  }

  getDeliveryHistory(
    limit = 100
  ): AlertDeliveryResult[] {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new Error(
        "History limit must be a positive integer."
      );
    }

    return this.deliveryHistory
      .slice(-limit)
      .map((result) => structuredClone(result));
  }

  private recordResults(
    results: AlertDeliveryResult[]
  ): void {
    this.deliveryHistory.push(...results);

    if (
      this.deliveryHistory.length >
      this.maximumHistory
    ) {
      this.deliveryHistory =
        this.deliveryHistory.slice(
          -this.maximumHistory
        );
    }
  }

  private validateAlert(alert: Alert): void {
    if (
      !alert.id.trim() ||
      !alert.title.trim() ||
      !alert.message.trim() ||
      !alert.source.trim()
    ) {
      throw new Error(
        "Alert ID, title, message, and source are required."
      );
    }

    if (
      Number.isNaN(Date.parse(alert.createdAt))
    ) {
      throw new Error(
        "Alert creation timestamp is invalid."
      );
    }

    if (
      !(alert.severity in severityRank)
    ) {
      throw new Error(
        "Alert severity is invalid."
      );
    }

    if (
      alert.message.length > 10000 ||
      alert.title.length > 300
    ) {
      throw new Error(
        "Alert content exceeds permitted size."
      );
    }
  }
}
