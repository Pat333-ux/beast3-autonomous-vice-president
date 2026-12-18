
import {
  createHmac,
  randomUUID
} from "node:crypto";

export type WebhookEventType =
  | "EXECUTIVE_ALERT"
  | "APPROVAL_REQUIRED"
  | "OPERATIONAL_EVENT"
  | "SECURITY_ALERT"
  | "COMPLIANCE_ALERT"
  | "SYSTEM_HEALTH"
  | "PROGRAM_UPDATE";

export type WebhookDeliveryStatus =
  | "SENT"
  | "FAILED"
  | "DISABLED";

export interface WebhookMessage {
  eventType: WebhookEventType;
  source: string;
  timestamp: string;
  referenceId?: string;
  payload: Record<string, unknown>;
}

export interface WebhookEndpoint {
  endpointId: string;
  url: string;
  enabled: boolean;
  secret: string;
  allowedEvents: WebhookEventType[];
}

export interface WebhookDeliveryResult {
  deliveryId: string;
  endpointId: string;
  eventType: WebhookEventType;
  status: WebhookDeliveryStatus;
  httpStatus?: number;
  timestamp: string;
  error?: string;
}

export interface WebhookAdapterConfig {
  enabled: boolean;
  requestTimeoutMs: number;
  maximumPayloadBytes: number;
}

const DEFAULT_CONFIG: WebhookAdapterConfig = {
  enabled: false,
  requestTimeoutMs: 10000,
  maximumPayloadBytes: 65536
};

export class WebhookAdapter {
  private readonly config: WebhookAdapterConfig;

  private readonly endpoints = new Map<
    string,
    WebhookEndpoint
  >();

  private readonly deliveries = new Map<
    string,
    WebhookDeliveryResult
  >();

  constructor(
    config: Partial<WebhookAdapterConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    this.validateConfiguration();
  }

  registerEndpoint(
    endpoint: WebhookEndpoint
  ): void {
    this.assertEnabled();

    this.validateEndpoint(endpoint);

    if (this.endpoints.has(endpoint.endpointId)) {
      throw new Error(
        "Webhook endpoint already exists."
      );
    }

    this.endpoints.set(
      endpoint.endpointId,
      { ...endpoint }
    );
  }

  async send(
    message: WebhookMessage
  ): Promise<WebhookDeliveryResult[]> {
    this.assertEnabled();
    this.validateMessage(message);

    const eligibleEndpoints = [
      ...this.endpoints.values()
    ].filter(
      (endpoint) =>
        endpoint.enabled &&
        endpoint.allowedEvents.includes(
          message.eventType
        )
    );

    const results = await Promise.all(
      eligibleEndpoints.map((endpoint) =>
        this.deliver(endpoint, message)
      )
    );

    return results;
  }

  getDelivery(
    deliveryId: string
  ): WebhookDeliveryResult | undefined {
    const delivery = this.deliveries.get(deliveryId);

    return delivery
      ? { ...delivery }
      : undefined;
  }

  listDeliveries(): WebhookDeliveryResult[] {
    return [...this.deliveries.values()].map(
      (delivery) => ({ ...delivery })
    );
  }

  private async deliver(
    endpoint: WebhookEndpoint,
    message: WebhookMessage
  ): Promise<WebhookDeliveryResult> {
    const deliveryId = randomUUID();
    const timestamp = new Date().toISOString();

    const body = JSON.stringify({
      eventId: deliveryId,
      ...message
    });

    const payloadSize = Buffer.byteLength(
      body,
      "utf8"
    );

    if (
      payloadSize >
      this.config.maximumPayloadBytes
    ) {
      return this.record({
        deliveryId,
        endpointId: endpoint.endpointId,
        eventType: message.eventType,
        status: "FAILED",
        timestamp,
        error: "Webhook payload exceeds configured size limit."
      });
    }

    const signature = createHmac(
      "sha256",
      endpoint.secret
    )
      .update(body)
      .digest("hex");

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      this.config.requestTimeoutMs
    );

    try {
      const response = await fetch(endpoint.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-BEAST-Event": message.eventType,
          "X-BEAST-Delivery": deliveryId,
          "X-BEAST-Signature": `sha256=${signature}`
        },
        body,
        signal: controller.signal
      });

      if (!response.ok) {
        return this.record({
          deliveryId,
          endpointId: endpoint.endpointId,
          eventType: message.eventType,
          status: "FAILED",
          httpStatus: response.status,
          timestamp,
          error: `Webhook endpoint returned HTTP ${response.status}.`
        });
      }

      return this.record({
        deliveryId,
        endpointId: endpoint.endpointId,
        eventType: message.eventType,
        status: "SENT",
        httpStatus: response.status,
        timestamp
      });
    } catch (error) {
      return this.record({
        deliveryId,
        endpointId: endpoint.endpointId,
        eventType: message.eventType,
        status: "FAILED",
        timestamp,
        error:
          error instanceof Error
            ? error.name === "AbortError"
              ? "Webhook request timed out."
              : error.message
            : "Unknown webhook delivery error."
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  private validateEndpoint(
    endpoint: WebhookEndpoint
  ): void {
    if (
      !endpoint.endpointId.trim() ||
      !endpoint.secret.trim()
    ) {
      throw new Error(
        "Endpoint ID and signing secret are required."
      );
    }

    const url = new URL(endpoint.url);

    if (url.protocol !== "https:") {
      throw new Error(
        "Webhook endpoints must use HTTPS."
      );
    }

    if (
      !Array.isArray(endpoint.allowedEvents) ||
      endpoint.allowedEvents.length === 0
    ) {
      throw new Error(
        "At least one authorized event type is required."
      );
    }
  }

  private validateMessage(
    message: WebhookMessage
  ): void {
    if (
      !message.source.trim() ||
      !message.timestamp.trim()
    ) {
      throw new Error(
        "Webhook source and timestamp are required."
      );
    }

    if (
      Number.isNaN(Date.parse(message.timestamp))
    ) {
      throw new Error(
        "Webhook timestamp is invalid."
      );
    }

    if (
      !message.payload ||
      typeof message.payload !== "object" ||
      Array.isArray(message.payload)
    ) {
      throw new Error(
        "Webhook payload must be an object."
      );
    }
  }

  private validateConfiguration(): void {
    if (
      !Number.isInteger(
        this.config.requestTimeoutMs
      ) ||
      this.config.requestTimeoutMs < 1000 ||
      this.config.requestTimeoutMs > 60000
    ) {
      throw new Error(
        "Webhook timeout must be between 1000 and 60000 milliseconds."
      );
    }

    if (
      !Number.isInteger(
        this.config.maximumPayloadBytes
      ) ||
      this.config.maximumPayloadBytes < 1024
    ) {
      throw new Error(
        "Maximum webhook payload must be at least 1024 bytes."
      );
    }
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "Webhook notifications are disabled."
      );
    }
  }

  private record(
    result: WebhookDeliveryResult
  ): WebhookDeliveryResult {
    this.deliveries.set(
      result.deliveryId,
      result
    );

    return { ...result };
  }
}
