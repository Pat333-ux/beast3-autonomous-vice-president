
export type EmailPriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "CRITICAL";

export type EmailDeliveryStatus =
  | "QUEUED"
  | "SENT"
  | "FAILED"
  | "DISABLED";

export interface EmailMessage {
  to: string[];
  subject: string;
  text: string;
  html?: string;
  priority: EmailPriority;
  category: string;
  referenceId?: string;
}

export interface EmailDeliveryResult {
  messageId: string;
  status: EmailDeliveryStatus;
  recipientCount: number;
  queuedAt: string;
  deliveredAt?: string;
  error?: string;
}

export interface EmailProvider {
  send(message: {
    to: string[];
    subject: string;
    text: string;
    html?: string;
    priority: EmailPriority;
  }): Promise<{
    messageId: string;
  }>;
}

export interface EmailAdapterConfig {
  enabled: boolean;
  senderAddress: string;
  allowedRecipients: string[];
  maximumRecipients: number;
  maximumMessageLength: number;
}

const DEFAULT_CONFIG: EmailAdapterConfig = {
  enabled: false,
  senderAddress: "",
  allowedRecipients: [],
  maximumRecipients: 10,
  maximumMessageLength: 20000
};

export class EmailAdapter {
  private readonly config: EmailAdapterConfig;

  private readonly provider?: EmailProvider;

  private readonly deliveryHistory = new Map<
    string,
    EmailDeliveryResult
  >();

  constructor(
    config: Partial<EmailAdapterConfig> = {},
    provider?: EmailProvider
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    this.provider = provider;

    this.validateConfiguration();
  }

  async send(
    message: EmailMessage
  ): Promise<EmailDeliveryResult> {
    const messageId = this.createMessageId();
    const queuedAt = new Date().toISOString();

    if (!this.config.enabled) {
      return this.record({
        messageId,
        status: "DISABLED",
        recipientCount: 0,
        queuedAt,
        error: "Email notifications are disabled."
      });
    }

    if (!this.provider) {
      return this.record({
        messageId,
        status: "FAILED",
        recipientCount: 0,
        queuedAt,
        error: "No email provider is configured."
      });
    }

    try {
      this.validateMessage(message);

      const response = await this.provider.send({
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
        priority: message.priority
      });

      return this.record({
        messageId: response.messageId,
        status: "SENT",
        recipientCount: message.to.length,
        queuedAt,
        deliveredAt: new Date().toISOString()
      });
    } catch (error) {
      return this.record({
        messageId,
        status: "FAILED",
        recipientCount: 0,
        queuedAt,
        error:
          error instanceof Error
            ? error.message
            : "Unknown email delivery failure."
      });
    }
  }

  getDelivery(
    messageId: string
  ): EmailDeliveryResult | undefined {
    const result = this.deliveryHistory.get(messageId);

    return result ? { ...result } : undefined;
  }

  listDeliveries(): EmailDeliveryResult[] {
    return [...this.deliveryHistory.values()].map(
      (result) => ({ ...result })
    );
  }

  getDeliverySummary(): {
    total: number;
    sent: number;
    failed: number;
    disabled: number;
  } {
    const deliveries = [...this.deliveryHistory.values()];

    return {
      total: deliveries.length,
      sent: deliveries.filter(
        (item) => item.status === "SENT"
      ).length,
      failed: deliveries.filter(
        (item) => item.status === "FAILED"
      ).length,
      disabled: deliveries.filter(
        (item) => item.status === "DISABLED"
      ).length
    };
  }

  private validateMessage(
    message: EmailMessage
  ): void {
    if (
      !Array.isArray(message.to) ||
      message.to.length === 0
    ) {
      throw new Error(
        "At least one email recipient is required."
      );
    }

    if (
      message.to.length >
      this.config.maximumRecipients
    ) {
      throw new Error(
        "Maximum recipient limit exceeded."
      );
    }

    for (const recipient of message.to) {
      if (!this.isValidEmail(recipient)) {
        throw new Error(
          `Invalid email address: ${recipient}`
        );
      }

      if (
        !this.config.allowedRecipients.includes(
          recipient.toLowerCase()
        )
      ) {
        throw new Error(
          `Recipient is not authorized: ${recipient}`
        );
      }
    }

    if (!message.subject.trim()) {
      throw new Error("Email subject is required.");
    }

    if (
      message.text.length >
      this.config.maximumMessageLength
    ) {
      throw new Error(
        "Email message exceeds the configured length limit."
      );
    }

    if (
      !message.text.trim() &&
      !message.html?.trim()
    ) {
      throw new Error(
        "Email must contain text or HTML content."
      );
    }
  }

  private validateConfiguration(): void {
    if (
      !Number.isInteger(
        this.config.maximumRecipients
      ) ||
      this.config.maximumRecipients < 1
    ) {
      throw new Error(
        "Maximum recipients must be a positive integer."
      );
    }

    if (
      !Number.isInteger(
        this.config.maximumMessageLength
      ) ||
      this.config.maximumMessageLength < 100
    ) {
      throw new Error(
        "Maximum message length must be at least 100 characters."
      );
    }

    if (
      this.config.enabled &&
      !this.config.senderAddress.trim()
    ) {
      throw new Error(
        "Sender address is required when email is enabled."
      );
    }
  }

  private isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  private createMessageId(): string {
    return `email-${Date.now()}-${Math.random()
      .toString(36)
      .slice(2, 10)}`;
  }

  private record(
    result: EmailDeliveryResult
  ): EmailDeliveryResult {
    this.deliveryHistory.set(
      result.messageId,
      result
    );

    return { ...result };
  }
}
