
import { randomUUID } from "node:crypto";

export type RotationStatus =
  | "PENDING"
  | "APPROVED"
  | "COMPLETED"
  | "CANCELLED"
  | "FAILED";

export interface KeyRotationRequest {
  rotationId: string;
  actorId: string;
  oldKeyId: string;
  newKeyId: string;
  requestedAt: string;
  reason: string;
  status: RotationStatus;
  approvedBy?: string;
  approvedAt?: string;
  completedAt?: string;
  failureReason?: string;
}

export interface RotationApproval {
  rotationId: string;
  approverId: string;
  authorizationReference: string;
}

export interface KeyRotationAdapter {
  activateKey(keyId: string): Promise<void>;
  deactivateKey(keyId: string): Promise<void>;
  isKeyActive(keyId: string): Promise<boolean>;
}

export class KeyRotationManager {
  private readonly rotations = new Map<
    string,
    KeyRotationRequest
  >();

  constructor(
    private readonly adapter: KeyRotationAdapter
  ) {}

  requestRotation(input: {
    actorId: string;
    oldKeyId: string;
    newKeyId: string;
    reason: string;
  }): KeyRotationRequest {
    if (
      !input.actorId.trim() ||
      !input.oldKeyId.trim() ||
      !input.newKeyId.trim() ||
      !input.reason.trim()
    ) {
      throw new Error(
        "All key rotation request fields are required."
      );
    }

    if (input.oldKeyId === input.newKeyId) {
      throw new Error(
        "Old and new key IDs must be different."
      );
    }

    const existing = Array.from(
      this.rotations.values()
    ).find(
      (rotation) =>
        rotation.oldKeyId === input.oldKeyId &&
        rotation.status !== "CANCELLED" &&
        rotation.status !== "FAILED" &&
        rotation.status !== "COMPLETED"
    );

    if (existing) {
      throw new Error(
        "An active rotation already exists for this key."
      );
    }

    const rotation: KeyRotationRequest = {
      rotationId: randomUUID(),
      actorId: input.actorId,
      oldKeyId: input.oldKeyId,
      newKeyId: input.newKeyId,
      requestedAt: new Date().toISOString(),
      reason: input.reason,
      status: "PENDING"
    };

    this.rotations.set(
      rotation.rotationId,
      rotation
    );

    return structuredClone(rotation);
  }

  approveRotation(
    approval: RotationApproval
  ): KeyRotationRequest {
    const rotation = this.requireRotation(
      approval.rotationId
    );

    if (rotation.status !== "PENDING") {
      throw new Error(
        "Only pending rotations can be approved."
      );
    }

    if (
      !approval.approverId.trim() ||
      !approval.authorizationReference.trim()
    ) {
      throw new Error(
        "Verified approver identity and authorization reference are required."
      );
    }

    if (approval.approverId === rotation.actorId) {
      throw new Error(
        "The requester cannot approve their own key rotation."
      );
    }

    rotation.status = "APPROVED";
    rotation.approvedBy = approval.approverId;
    rotation.approvedAt = new Date().toISOString();

    return structuredClone(rotation);
  }

  async executeRotation(
    rotationId: string
  ): Promise<KeyRotationRequest> {
    const rotation = this.requireRotation(rotationId);

    if (rotation.status !== "APPROVED") {
      throw new Error(
        "Rotation must be approved before execution."
      );
    }

    try {
      const oldKeyActive =
        await this.adapter.isKeyActive(
          rotation.oldKeyId
        );

      const newKeyActive =
        await this.adapter.isKeyActive(
          rotation.newKeyId
        );

      if (!oldKeyActive) {
        throw new Error(
          "Old key is not active."
        );
      }

      if (newKeyActive) {
        throw new Error(
          "New key is already active."
        );
      }

      // Activate the replacement before retiring
      // the old key to reduce service interruption.
      await this.adapter.activateKey(
        rotation.newKeyId
      );

      const replacementActive =
        await this.adapter.isKeyActive(
          rotation.newKeyId
        );

      if (!replacementActive) {
        throw new Error(
          "Replacement key activation could not be verified."
        );
      }

      await this.adapter.deactivateKey(
        rotation.oldKeyId
      );

      const oldKeyStillActive =
        await this.adapter.isKeyActive(
          rotation.oldKeyId
        );

      if (oldKeyStillActive) {
        throw new Error(
          "Old key deactivation could not be verified."
        );
      }

      rotation.status = "COMPLETED";
      rotation.completedAt = new Date().toISOString();

      return structuredClone(rotation);
    } catch (error) {
      rotation.status = "FAILED";
      rotation.failureReason =
        error instanceof Error
          ? error.message
          : "Unknown key rotation failure.";

      // Do not automatically revoke either key.
      // Recovery requires an independently authorized
      // operational procedure.
      throw error;
    }
  }

  cancelRotation(
    rotationId: string,
    reason: string
  ): KeyRotationRequest {
    const rotation = this.requireRotation(rotationId);

    if (
      rotation.status !== "PENDING" &&
      rotation.status !== "APPROVED"
    ) {
      throw new Error(
        "Only pending or approved rotations can be cancelled."
      );
    }

    if (!reason.trim()) {
      throw new Error(
        "Cancellation reason is required."
      );
    }

    rotation.status = "CANCELLED";
    rotation.failureReason =
      `Cancelled: ${reason}`;

    return structuredClone(rotation);
  }

  getRotation(
    rotationId: string
  ): KeyRotationRequest | undefined {
    const rotation = this.rotations.get(rotationId);

    return rotation
      ? structuredClone(rotation)
      : undefined;
  }

  getRotationHistory(): KeyRotationRequest[] {
    return Array.from(
      this.rotations.values()
    ).map((rotation) =>
      structuredClone(rotation)
    );
  }

  private requireRotation(
    rotationId: string
  ): KeyRotationRequest {
    const rotation = this.rotations.get(rotationId);

    if (!rotation) {
      throw new Error(
        `Rotation not found: ${rotationId}`
      );
    }

    return rotation;
  }
}
