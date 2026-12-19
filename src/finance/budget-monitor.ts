
import { createHash, randomUUID } from "node:crypto";

export type BudgetStatus =
  | "DRAFT"
  | "ACTIVE"
  | "FROZEN"
  | "CLOSED";

export type BudgetAlertLevel =
  | "INFO"
  | "WARNING"
  | "CRITICAL";

export interface BudgetRecord {
  id: string;
  budgetCode: string;
  department: string;
  programId?: string;
  fiscalPeriod: string;
  currency: string;
  allocatedAmount: number;
  committedAmount: number;
  actualSpentAmount: number;
  status: BudgetStatus;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface CreateBudgetInput {
  budgetCode: string;
  department: string;
  programId?: string;
  fiscalPeriod: string;
  currency: string;
  allocatedAmount: number;
}

export interface BudgetTransaction {
  id: string;
  budgetId: string;
  transactionReference: string;
  amount: number;
  type: "COMMITMENT" | "COMMITMENT_RELEASE" | "EXPENDITURE";
  description: string;
  recordedBy: string;
  recordedAt: string;
}

export interface BudgetAuthorization {
  actorId: string;
  authorizationReference: string;
  verified: boolean;
  humanApprovalVerified: boolean;
}

export interface BudgetAlert {
  id: string;
  budgetId: string;
  level: BudgetAlertLevel;
  message: string;
  utilizationPercent: number;
  createdAt: string;
}

export interface BudgetAuditEvent {
  id: string;
  entityId: string;
  action: string;
  actorId: string;
  timestamp: string;
  previousHash: string;
  hash: string;
}

export interface BudgetSummary {
  budgetId: string;
  allocated: number;
  committed: number;
  actualSpent: number;
  available: number;
  utilizationPercent: number;
  status: BudgetStatus;
  alertLevel: BudgetAlertLevel;
  generatedAt: string;
}

export class BudgetMonitor {
  private readonly budgets = new Map<string, BudgetRecord>();
  private readonly budgetCodes = new Map<string, string>();
  private readonly transactions = new Map<string, BudgetTransaction>();
  private readonly transactionReferences = new Set<string>();
  private readonly alerts: BudgetAlert[] = [];
  private readonly events: BudgetAuditEvent[] = [];

  private readonly genesisHash = "BUDGET_MONITOR_GENESIS";
  private lastHash = this.genesisHash;

  createBudget(
    input: CreateBudgetInput,
    authorization: BudgetAuthorization
  ): BudgetRecord {
    this.validateAuthorization(authorization);
    this.validateBudgetInput(input);

    const code = input.budgetCode.trim().toUpperCase();

    if (this.budgetCodes.has(code)) {
      throw new Error(`Budget code already exists: ${code}`);
    }

    const now = new Date().toISOString();

    const budget: BudgetRecord = {
      id: randomUUID(),
      budgetCode: code,
      department: input.department.trim(),
      programId: input.programId?.trim(),
      fiscalPeriod: input.fiscalPeriod.trim(),
      currency: input.currency.trim().toUpperCase(),
      allocatedAmount: input.allocatedAmount,
      committedAmount: 0,
      actualSpentAmount: 0,
      status: "DRAFT",
      createdAt: now,
      updatedAt: now,
      version: 1
    };

    this.budgets.set(budget.id, budget);
    this.budgetCodes.set(code, budget.id);

    this.recordEvent(
      budget.id,
      "BUDGET_CREATED",
      authorization.actorId
    );

    return this.cloneBudget(budget);
  }

  activateBudget(
    budgetId: string,
    authorization: BudgetAuthorization
  ): BudgetRecord {
    this.validateAuthorization(authorization);

    const budget = this.requireBudget(budgetId);

    if (budget.status !== "DRAFT") {
      throw new Error("Only draft budgets can be activated.");
    }

    budget.status = "ACTIVE";
    this.touch(budget);

    this.recordEvent(
      budgetId,
      "BUDGET_ACTIVATED",
      authorization.actorId
    );

    return this.cloneBudget(budget);
  }

  getBudget(budgetId: string): BudgetRecord | undefined {
    const budget = this.budgets.get(budgetId);
    return budget ? this.cloneBudget(budget) : undefined;
  }

  getBudgetByCode(code: string): BudgetRecord | undefined {
    const id = this.budgetCodes.get(code.trim().toUpperCase());
    return id ? this.getBudget(id) : undefined;
  }

  listBudgets(filters: {
    department?: string;
    programId?: string;
    status?: BudgetStatus;
    fiscalPeriod?: string;
  } = {}): BudgetRecord[] {
    return [...this.budgets.values()]
      .filter(budget =>
        !filters.department ||
        budget.department.toLowerCase() ===
          filters.department.toLowerCase()
      )
      .filter(budget =>
        !filters.programId ||
        budget.programId === filters.programId
      )
      .filter(budget =>
        !filters.status || budget.status === filters.status
      )
      .filter(budget =>
        !filters.fiscalPeriod ||
        budget.fiscalPeriod === filters.fiscalPeriod
      )
      .map(budget => this.cloneBudget(budget));
  }

  recordCommitment(
    budgetId: string,
    reference: string,
    amount: number,
    description: string,
    authorization: BudgetAuthorization
  ): BudgetTransaction {
    this.validateAuthorization(authorization);

    const budget = this.requireActiveBudget(budgetId);
    this.validateTransaction(reference, amount, description);

    if (this.availableAmount(budget) < amount) {
      throw new Error("Commitment exceeds available budget.");
    }

    const transaction = this.createTransaction(
      budget,
      reference,
      amount,
      "COMMITMENT",
      description,
      authorization.actorId
    );

    budget.committedAmount += amount;
    this.touch(budget);

    this.recordEvent(
      budgetId,
      "BUDGET_COMMITMENT_RECORDED",
      authorization.actorId
    );

    this.evaluateAlerts(budget);

    return { ...transaction };
  }

  releaseCommitment(
    budgetId: string,
    reference: string,
    amount: number,
    description: string,
    authorization: BudgetAuthorization
  ): BudgetTransaction {
    this.validateAuthorization(authorization);

    const budget = this.requireActiveBudget(budgetId);
    this.validateTransaction(reference, amount, description);

    if (amount > budget.committedAmount) {
      throw new Error("Release exceeds outstanding commitments.");
    }

    const transaction = this.createTransaction(
      budget,
      reference,
      amount,
      "COMMITMENT_RELEASE",
      description,
      authorization.actorId
    );

    budget.committedAmount -= amount;
    this.touch(budget);

    this.recordEvent(
      budgetId,
      "BUDGET_COMMITMENT_RELEASED",
      authorization.actorId
    );

    this.evaluateAlerts(budget);

    return { ...transaction };
  }

  recordExpenditure(
    budgetId: string,
    reference: string,
    amount: number,
    description: string,
    authorization: BudgetAuthorization
  ): BudgetTransaction {
    this.validateAuthorization(authorization);

    const budget = this.requireActiveBudget(budgetId);
    this.validateTransaction(reference, amount, description);

    if (amount > budget.committedAmount) {
      throw new Error(
        "Expenditure exceeds outstanding commitments."
      );
    }

    const transaction = this.createTransaction(
      budget,
      reference,
      amount,
      "EXPENDITURE",
      description,
      authorization.actorId
    );

    budget.committedAmount -= amount;
    budget.actualSpentAmount += amount;
    this.touch(budget);

    this.recordEvent(
      budgetId,
      "BUDGET_EXPENDITURE_RECORDED",
      authorization.actorId
    );

    this.evaluateAlerts(budget);

    return { ...transaction };
  }

  freezeBudget(
    budgetId: string,
    reason: string,
    authorization: BudgetAuthorization
  ): BudgetRecord {
    this.validateAuthorization(authorization);

    if (!reason.trim()) {
      throw new Error("A freeze reason is required.");
    }

    const budget = this.requireBudget(budgetId);

    if (budget.status !== "ACTIVE") {
      throw new Error("Only active budgets can be frozen.");
    }

    budget.status = "FROZEN";
    this.touch(budget);

    this.recordEvent(
      budgetId,
      `BUDGET_FROZEN: ${reason.trim()}`,
      authorization.actorId
    );

    return this.cloneBudget(budget);
  }

  closeBudget(
    budgetId: string,
    authorization: BudgetAuthorization
  ): BudgetRecord {
    this.validateAuthorization(authorization);

    const budget = this.requireBudget(budgetId);

    if (budget.status !== "ACTIVE" && budget.status !== "FROZEN") {
      throw new Error("Only active or frozen budgets can be closed.");
    }

    budget.status = "CLOSED";
    this.touch(budget);

    this.recordEvent(
      budgetId,
      "BUDGET_CLOSED",
      authorization.actorId
    );

    return this.cloneBudget(budget);
  }

  getSummary(budgetId: string): BudgetSummary {
    const budget = this.requireBudget(budgetId);

    const available = this.availableAmount(budget);
    const utilized =
      budget.allocatedAmount === 0
        ? 0
        : (
            (budget.actualSpentAmount + budget.committedAmount) /
            budget.allocatedAmount
          ) * 100;

    const alertLevel: BudgetAlertLevel =
      utilized >= 100
        ? "CRITICAL"
        : utilized >= 85
          ? "WARNING"
          : "INFO";

    return {
      budgetId,
      allocated: budget.allocatedAmount,
      committed: budget.committedAmount,
      actualSpent: budget.actualSpentAmount,
      available,
      utilizationPercent: Number(utilized.toFixed(2)),
      status: budget.status,
      alertLevel,
      generatedAt: new Date().toISOString()
    };
  }

  getTransactions(budgetId: string): BudgetTransaction[] {
    return [...this.transactions.values()]
      .filter(transaction => transaction.budgetId === budgetId)
      .map(transaction => ({ ...transaction }));
  }

  getAlerts(budgetId?: string): BudgetAlert[] {
    return this.alerts
      .filter(alert => !budgetId || alert.budgetId === budgetId)
      .map(alert => ({ ...alert }));
  }

  getAuditEvents(budgetId: string): BudgetAuditEvent[] {
    return this.events
      .filter(event => event.entityId === budgetId)
      .map(event => ({ ...event }));
  }

  verifyAuditChain(): boolean {
    let previousHash = this.genesisHash;

    for (const event of this.events) {
      if (event.previousHash !== previousHash) {
        return false;
      }

      const expected = this.hash({
        id: event.id,
        entityId: event.entityId,
        action: event.action,
        actorId: event.actorId,
        timestamp: event.timestamp,
        previousHash: event.previousHash
      });

      if (expected !== event.hash) {
        return false;
      }

      previousHash = event.hash;
    }

    return previousHash === this.lastHash;
  }

  private evaluateAlerts(budget: BudgetRecord): void {
    const summary = this.getSummary(budget.id);

    if (summary.utilizationPercent >= 100) {
      this.createAlert(
        budget,
        "CRITICAL",
        "Budget allocation is fully utilized or exceeded.",
        summary.utilizationPercent
      );
    } else if (summary.utilizationPercent >= 85) {
      this.createAlert(
        budget,
        "WARNING",
        "Budget utilization has reached the warning threshold.",
        summary.utilizationPercent
      );
    }
  }

  private createAlert(
    budget: BudgetRecord,
    level: BudgetAlertLevel,
    message: string,
    utilizationPercent: number
  ): void {
    this.alerts.push({
      id: randomUUID(),
      budgetId: budget.id,
      level,
      message,
      utilizationPercent,
      createdAt: new Date().toISOString()
    });
  }

  private createTransaction(
    budget: BudgetRecord,
    reference: string,
    amount: number,
    type: BudgetTransaction["type"],
    description: string,
    actorId: string
  ): BudgetTransaction {
    const transaction: BudgetTransaction = {
      id: randomUUID(),
      budgetId: budget.id,
      transactionReference: reference.trim(),
      amount,
      type,
      description: description.trim(),
      recordedBy: actorId,
      recordedAt: new Date().toISOString()
    };

    this.transactions.set(transaction.id, transaction);
    this.transactionReferences.add(reference.trim());

    return transaction;
  }

  private validateTransaction(
    reference: string,
    amount: number,
    description: string
  ): void {
    if (!reference?.trim() || !description?.trim()) {
      throw new Error(
        "Transaction reference and description are required."
      );
    }

    if (!Number.isFinite(amount) || amount <= 0) {
      throw new Error("Transaction amount must be greater than zero.");
    }

    if (this.transactionReferences.has(reference.trim())) {
      throw new Error("Duplicate transaction reference.");
    }
  }

  private validateBudgetInput(input: CreateBudgetInput): void {
    if (
      !input.budgetCode?.trim() ||
      !input.department?.trim() ||
      !input.fiscalPeriod?.trim() ||
      !input.currency?.trim()
    ) {
      throw new Error("Required budget fields are missing.");
    }

    if (
      !Number.isFinite(input.allocatedAmount) ||
      input.allocatedAmount <= 0
    ) {
      throw new Error("Allocated amount must be greater than zero.");
    }

    if (!/^[A-Z]{3}$/.test(input.currency.trim().toUpperCase())) {
      throw new Error("Currency must be a three-letter currency code.");
    }
  }

  private validateAuthorization(
    authorization: BudgetAuthorization
  ): void {
    if (
      !authorization ||
      !authorization.actorId.trim() ||
      !authorization.authorizationReference.trim() ||
      authorization.verified !== true ||
      authorization.humanApprovalVerified !== true
    ) {
      throw new Error(
        "Verified authorization and human approval are required."
      );
    }
  }

  private requireBudget(budgetId: string): BudgetRecord {
    const budget = this.budgets.get(budgetId);

    if (!budget) {
      throw new Error(`Budget not found: ${budgetId}`);
    }

    return budget;
  }

  private requireActiveBudget(budgetId: string): BudgetRecord {
    const budget = this.requireBudget(budgetId);

    if (budget.status !== "ACTIVE") {
      throw new Error("Budget is not active.");
    }

    return budget;
  }

  private availableAmount(budget: BudgetRecord): number {
    return (
      budget.allocatedAmount -
      budget.actualSpentAmount -
      budget.committedAmount
    );
  }

  private touch(budget: BudgetRecord): void {
    budget.updatedAt = new Date().toISOString();
    budget.version += 1;
  }

  private recordEvent(
    entityId: string,
    action: string,
    actorId: string
  ): void {
    const data = {
      id: randomUUID(),
      entityId,
      action,
      actorId,
      timestamp: new Date().toISOString(),
      previousHash: this.lastHash
    };

    const event: BudgetAuditEvent = {
      ...data,
      hash: this.hash(data)
    };

    this.events.push(event);
    this.lastHash = event.hash;
  }

  private hash(data: object): string {
    return createHash("sha256")
      .update(JSON.stringify(data))
      .digest("hex");
  }

  private cloneBudget(budget: BudgetRecord): BudgetRecord {
    return { ...budget };
  }
}
