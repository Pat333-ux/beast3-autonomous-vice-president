
import {
  AutonomousVicePresident,
  ExecutiveDirective,
  ExecutiveDecisionRecord
} from "./vice-president";

import {
  ExecutiveContinuityController
} from "./continuity-controller";

export type CommandRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type CommandExecutionStatus =
  | "RECEIVED"
  | "REJECTED"
  | "ESCALATED"
  | "MONITOR_ONLY"
  | "EXECUTED"
  | "EXECUTION_FAILED";

export interface ExecutiveCommand {
  commandId: string;
  directive: ExecutiveDirective;
  operationType: string;
  risk: CommandRisk;
  payload: Record<string, unknown>;
}

export interface CommandExecutionResult {
  commandId: string;
  status: CommandExecutionStatus;
  reason: string;
  executiveDecision: ExecutiveDecisionRecord;
  result?: unknown;
  processedAt: string;
}

export type CommandHandler = (
  command: ExecutiveCommand
) => Promise<unknown>;

export interface CommandRouterOptions {
  vicePresident: AutonomousVicePresident;
  continuityController: ExecutiveContinuityController;
}

export class ExecutiveCommandRouter {
  private readonly vicePresident: AutonomousVicePresident;
  private readonly continuityController: ExecutiveContinuityController;

  private readonly handlers = new Map<string, CommandHandler>();

  private readonly processedCommands = new Set<string>();

  constructor(options: CommandRouterOptions) {
    this.vicePresident = options.vicePresident;
    this.continuityController = options.continuityController;
  }

  registerHandler(
    operationType: string,
    handler: CommandHandler
  ): void {
    if (!operationType.trim()) {
      throw new Error("Operation type is required.");
    }

    if (this.handlers.has(operationType)) {
      throw new Error(
        `A handler is already registered for ${operationType}.`
      );
    }

    this.handlers.set(operationType, handler);
  }

  async route(
    command: ExecutiveCommand
  ): Promise<CommandExecutionResult> {
    if (!command.commandId?.trim()) {
      throw new Error("Command ID is required.");
    }

    if (this.processedCommands.has(command.commandId)) {
      throw new Error("Duplicate command rejected.");
    }

    this.processedCommands.add(command.commandId);

    const decision =
      this.vicePresident.processDirective(command.directive);

    if (decision.decision === "REJECT") {
      return this.result(
        command,
        "REJECTED",
        decision.reason,
        decision
      );
    }

    if (decision.decision === "ESCALATE") {
      return this.result(
        command,
        "ESCALATED",
        decision.reason,
        decision
      );
    }

    if (decision.decision !== "APPROVE") {
      return this.result(
        command,
        "MONITOR_ONLY",
        decision.reason,
        decision
      );
    }

    const continuity =
      this.continuityController.assessContinuity();

    if (
      continuity.mode !== "NORMAL" &&
      continuity.mode !== "DELEGATED_OPERATIONS"
    ) {
      return this.result(
        command,
        "ESCALATED",
        "Current continuity mode does not permit execution.",
        decision
      );
    }

    if (
      command.risk === "HIGH" ||
      command.risk === "CRITICAL"
    ) {
      return this.result(
        command,
        "ESCALATED",
        "High-risk and critical commands require human review.",
        decision
      );
    }

    if (
      continuity.mode === "DELEGATED_OPERATIONS" &&
      !this.continuityController.isOperationPermitted(
        command.operationType,
        continuity
      )
    ) {
      return this.result(
        command,
        "REJECTED",
        "Operation is outside the permitted continuity scope.",
        decision
      );
    }

    const handler = this.handlers.get(command.operationType);

    if (!handler) {
      return this.result(
        command,
        "REJECTED",
        "No authorized handler is registered for this operation.",
        decision
      );
    }

    try {
      const result = await handler(command);

      return this.result(
        command,
        "EXECUTED",
        "Command handler completed successfully.",
        decision,
        result
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unknown execution error.";

      return this.result(
        command,
        "EXECUTION_FAILED",
        message,
        decision
      );
    }
  }

  private result(
    command: ExecutiveCommand,
    status: CommandExecutionStatus,
    reason: string,
    executiveDecision: ExecutiveDecisionRecord,
    result?: unknown
  ): CommandExecutionResult {
    return {
      commandId: command.commandId,
      status,
      reason,
      executiveDecision,
      result,
      processedAt: new Date().toISOString()
    };
  }
}
