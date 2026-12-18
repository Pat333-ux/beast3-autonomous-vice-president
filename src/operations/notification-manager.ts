import { randomUUID } from "node:crypto";

export type NotificationPriority =
  | "CRITICAL"
  | "HIGH"
  | "NORMAL"
  | "LOW";

export type NotificationCategory =
  | "EXECUTIVE"
  | "APPROVAL"
  | "INCIDENT"
  | "OPERATIONS"
  | "SECURITY"
  | "COMPLIANCE"
  | "SYSTEM";

export type NotificationStatus =
  | "PENDING"
  | "SENT"
  | "FAILED"
  | "CANCELLED";

export interface NotificationInput {
  recipientId: string;
  title: string;
  message: string;
  category: NotificationCategory;
  priority: NotificationPriority;
  referenceId?: string;
  requiresAcknowledgement: boolean;
}

export interface NotificationRecord extends NotificationInput {
  id: string;
  status: NotificationStatus;
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  acknowledgedAt?: string;
  failureReason?: string;
}

export interface NotificationSummary {
  total: number;
  pending: number;
  sent: number;
  failed: number;
  acknowledged: number;
}

export class NotificationManager {
  private notifications = new Map<string, NotificationRecord>();

  createNotification(
    input: NotificationInput
  ): NotificationRecord {
    if (!input.recipientId.trim()) {
      throw new Error("Notification recipient is required.");
    }

    if (!input.title.trim() || !input.message.trim()) {
      throw new Error("Notification title and message are required.");
    }

    const now = new Date().toISOString();

    const record: NotificationRecord = {
      ...input,
      id: randomUUID(),
      status: "PENDING",
      createdAt: now,
      updatedAt: now
    };

    this.notifications.set(record.id, record);

    return structuredClone(record);
  }

  markAsSent(notificationId: string): NotificationRecord {
    const notification = this.requireNotification(notificationId);

    if (notification.status !== "PENDING") {
      throw new Error("Only pending notifications can be marked as sent.");
    }

    const now = new Date().toISOString();

    notification.status = "SENT";
    notification.sentAt = now;
    notification.updatedAt = now;

    return structuredClone(notification);
  }

  markAsFailed(
    notificationId: string,
    failureReason: string
  ): NotificationRecord {
    const notification = this.requireNotification(notificationId);

    if (notification.status !== "PENDING") {
      throw new Error("Only pending notifications can fail delivery.");
    }

    if (!failureReason.trim()) {
      throw new Error("A failure reason is required.");
    }

    notification.status = "FAILED";
    notification.failureReason = failureReason;
    notification.updatedAt = new Date().toISOString();

    return structuredClone(notification);
  }

  acknowledge(
    notificationId: string,
    recipientId: string
  ): NotificationRecord {
    const notification = this.requireNotification(notificationId);

    if (notification.recipientId !== recipientId) {
      throw new Error("Only the intended recipient can acknowledge.");
    }

    if (notification.status !== "SENT") {
      throw new Error("Only sent notifications can be acknowledged.");
    }

    if (!notification.requiresAcknowledgement) {
      throw new Error("Acknowledgement is not required.");
    }

    if (notification.acknowledgedAt) {
      return structuredClone(notification);
    }

    const now = new Date().toISOString();

    notification.acknowledgedAt = now;
    notification.updatedAt = now;

    return structuredClone(notification);
  }

  cancelNotification(notificationId: string): NotificationRecord {
    const notification = this.requireNotification(notificationId);

    if (
      notification.status === "SENT" ||
      notification.status === "CANCELLED"
    ) {
      throw new Error("This notification cannot be cancelled.");
    }

    notification.status = "CANCELLED";
    notification.updatedAt = new Date().toISOString();

    return structuredClone(notification);
  }

  getNotification(
    notificationId: string
  ): NotificationRecord | undefined {
    const notification = this.notifications.get(notificationId);

    return notification
      ? structuredClone(notification)
      : undefined;
  }

  listNotifications(): NotificationRecord[] {
    return Array.from(this.notifications.values()).map(
      (notification) => structuredClone(notification)
    );
  }

  listPending(): NotificationRecord[] {
    return this.listNotifications().filter(
      (notification) => notification.status === "PENDING"
    );
  }

  listCritical(): NotificationRecord[] {
    return this.listNotifications().filter(
      (notification) =>
        notification.priority === "CRITICAL" &&
        notification.status !== "CANCELLED"
    );
  }

  getSummary(): NotificationSummary {
    const records = this.listNotifications();

    return {
      total: records.length,
      pending: records.filter((item) => item.status === "PENDING").length,
      sent: records.filter((item) => item.status === "SENT").length,
      failed: records.filter((item) => item.status === "FAILED").length,
      acknowledged: records.filter(
        (item) => Boolean(item.acknowledgedAt)
      ).length
    };
  }

  private requireNotification(
    notificationId: string
  ): NotificationRecord {
    const notification = this.notifications.get(notificationId);

    if (!notification) {
      throw new Error(`Notification not found: ${notificationId}`);
    }

    return notification;
  }
}
