
/**
 * BEAST 3.0
 * Executive Vice President Engine
 *
 * Phase 8 — Shared Integration Contracts
 *
 * Defines common interfaces used by the decision,
 * authorization, persistence, and audit layers.
 *
 * These contracts do not independently grant authority.
 */

import type {
  DecisionRecord,
  DecisionAuditEvent,
} from "../decisions/decision-types";

export type IntegrationComponent =
  | "decision"
  | "authorization"
  | "authority_verification"
  | "persistence"
  | "audit"
  | "workflow";

export type IntegrationErrorCode =
  | "INVALID_INPUT"
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "AUTHORITY_NOT_VERIFIED"
  | "CONFLICT"
  | "PERSISTENCE_FAILURE"
  | "INTEGRITY_FAILURE"
  | "DEPENDENCY_UNAVAILABLE"
  | "INTERNAL_ERROR";

export interface IntegrationError {
  code: IntegrationErrorCode;
  component: IntegrationComponent;
  message: string;
  retryable: boolean;
  occurredAt: string;
  correlationId: string;
}

export interface IntegrationSuccess<T> {
  success: true;
  data: T;
  correlationId: string;
}

export interface IntegrationFailure {
  success: false;
  error: IntegrationError;
  correlationId: string;
}

export type IntegrationResult<T> =
  | IntegrationSuccess<T>
  | IntegrationFailure;

export interface IntegrationActor {
  principalId: string;
  authenticated: boolean;
  authenticationMethod: string;
}

export interface IntegrationContext {
  correlationId: string;
  actor: IntegrationActor;
  initiatedAt: string;
  source: string;
}

export interface IntegrationHealth {
  component: IntegrationComponent;
  available: boolean;
  checkedAt: string;
  message?: string;
}

export interface IntegrationHealthReport {
  healthy: boolean;
  components: IntegrationHealth[];
  checkedAt: string;
}

export interface DecisionIntegrationEvent {
  eventId: string;
  decisionId: string;
  eventType: string;
  actorId: string;
  occurredAt: string;
  correlationId: string;
  payload: Record<string, unknown>;
}

export interface AuthorizationIntegrationRequest {
  decisionId: string;
  reviewerIds: string[];
  requiredApprovals: number;
  correlationId: string;
}

export interface AuthorizationIntegrationResult {
  routeId: string;
  decisionId: string;
  status:
    | "pending"
    | "approved"
    | "rejected"
    | "returned"
    | "cancelled";
  requiredApprovals: number;
  completedApprovals: number;
}

export interface DecisionPersistenceRequest {
  record: DecisionRecord;
  expectedUpdatedAt?: string;
  correlationId: string;
}

export interface DecisionPersistenceResult {
  decisionId: string;
  persisted: boolean;
  updatedAt: string;
}

export interface AuditPersistenceRequest {
  event: DecisionAuditEvent;
  correlationId: string;
}

export interface AuditPersistenceResult {
  eventId: string;
  persisted: boolean;
  recordedAt: string;
}

export interface IntegrationTransaction {
  transactionId: string;
  startedAt: string;
  committedAt?: string;
  rolledBackAt?: string;
  status: "active" | "committed" | "rolled_back";
}

export interface IntegrationTransactionManager {
  execute<T>(
    operation: (
      transaction: unknown
    ) => Promise<T>
  ): Promise<T>;
}

export interface IntegrationComponentContract {
  readonly component: IntegrationComponent;

  healthCheck(): Promise<IntegrationHealth>;

  initialize(): Promise<void>;

  shutdown(): Promise<void>;
}

/**
 * Converts unknown errors into a consistent
 * integration error representation.
 */
export function normalizeIntegrationError(
  error: unknown,
  component: IntegrationComponent,
  correlationId: string
): IntegrationError {
  const message =
    error instanceof Error
      ? error.message
      : "An unknown integration error occurred.";

  return {
    code: "INTERNAL_ERROR",
    component,
    message,
    retryable: false,
    occurredAt: new Date().toISOString(),
    correlationId,
  };
}

/**
 * Creates a standardized successful result.
 */
export function integrationSuccess<T>(
  data: T,
  correlationId: string
): IntegrationSuccess<T> {
  return {
    success: true,
    data,
    correlationId,
  };
}

/**
 * Creates a standardized failed result.
 */
export function integrationFailure(
  error: IntegrationError
): IntegrationFailure {
  return {
    success: false,
    error,
    correlationId: error.correlationId,
  };
}

/**
 * Validates the minimum requirements for an
 * integration context.
 */
export function validateIntegrationContext(
  context: IntegrationContext
): boolean {
  return Boolean(
    context.correlationId.trim() &&
    context.actor.principalId.trim() &&
    context.actor.authenticated &&
    context.actor.authenticationMethod.trim() &&
    context.source.trim()
  );
}
