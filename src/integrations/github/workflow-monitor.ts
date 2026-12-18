
import { GitHubApp } from "./github-app.js";

export type WorkflowConclusion =
  | "success"
  | "failure"
  | "cancelled"
  | "skipped"
  | "timed_out"
  | "action_required"
  | "neutral"
  | null;

export type WorkflowHealth =
  | "HEALTHY"
  | "WARNING"
  | "CRITICAL"
  | "UNKNOWN";

export interface WorkflowMonitorConfig {
  enabled: boolean;
  maximumRunsPerRepository: number;
  failureWarningThreshold: number;
  failureCriticalThreshold: number;
}

export interface GitHubWorkflowRun {
  id: number;
  name: string;
  workflow_id: number;
  head_branch: string;
  head_sha: string;
  status: string;
  conclusion: WorkflowConclusion;
  event: string;
  html_url: string;
  created_at: string;
  updated_at: string;
  run_attempt: number;
}

export interface WorkflowAlert {
  alertId: string;
  repository: string;
  workflowName: string;
  runId: number;
  severity: "MEDIUM" | "HIGH" | "CRITICAL";
  message: string;
  detectedAt: string;
  acknowledged: boolean;
}

export interface WorkflowSnapshot {
  repository: string;
  checkedAt: string;
  totalRuns: number;
  successfulRuns: number;
  failedRuns: number;
  cancelledRuns: number;
  inProgressRuns: number;
  health: WorkflowHealth;
}

export interface WorkflowMonitorReport {
  generatedAt: string;
  repositoriesChecked: number;
  snapshots: WorkflowSnapshot[];
  alerts: WorkflowAlert[];
}

const DEFAULT_CONFIG: WorkflowMonitorConfig = {
  enabled: false,
  maximumRunsPerRepository: 50,
  failureWarningThreshold: 2,
  failureCriticalThreshold: 5
};

export class WorkflowMonitor {
  private readonly config: WorkflowMonitorConfig;

  private readonly snapshots = new Map<
    string,
    WorkflowSnapshot
  >();

  private readonly alerts = new Map<
    string,
    WorkflowAlert
  >();

  constructor(
    private readonly github: GitHubApp,
    config: Partial<WorkflowMonitorConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    if (
      !Number.isInteger(this.config.maximumRunsPerRepository) ||
      this.config.maximumRunsPerRepository < 1 ||
      !Number.isInteger(this.config.failureWarningThreshold) ||
      !Number.isInteger(this.config.failureCriticalThreshold) ||
      this.config.failureWarningThreshold < 1 ||
      this.config.failureCriticalThreshold <
        this.config.failureWarningThreshold
    ) {
      throw new Error(
        "Invalid workflow monitoring configuration."
      );
    }
  }

  async runMonitoringCycle(): Promise<WorkflowMonitorReport> {
    if (!this.config.enabled) {
      throw new Error(
        "GitHub workflow monitoring is disabled."
      );
    }

    const repositories = await this.github.listRepositories();

    const snapshots: WorkflowSnapshot[] = [];
    const cycleAlerts: WorkflowAlert[] = [];

    for (const repository of repositories) {
      try {
        const snapshot = await this.inspectRepository(
          repository.full_name
        );

        snapshots.push(snapshot);

        cycleAlerts.push(
          ...this.getRepositoryAlerts(
            repository.full_name
          )
        );
      } catch (error) {
        cycleAlerts.push(
          this.createAlert(
            repository.full_name,
            "UNKNOWN",
            0,
            "CRITICAL",
            error instanceof Error
              ? error.message
              : "Unknown workflow monitoring failure."
          )
        );
      }
    }

    return {
      generatedAt: new Date().toISOString(),
      repositoriesChecked: repositories.length,
      snapshots,
      alerts: this.uniqueAlerts(cycleAlerts)
    };
  }

  async inspectRepository(
    fullName: string
  ): Promise<WorkflowSnapshot> {
    const [owner, repository] = fullName.split("/");

    if (!owner || !repository) {
      throw new Error(
        "Repository must use owner/repository format."
      );
    }

    const token = await this.github.authenticate();

    const response = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/actions/runs?per_page=${this.config.maximumRunsPerRepository}`,
      {
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token.token}`,
          "X-GitHub-Api-Version": "2022-11-28"
        }
      }
    );

    if (!response.ok) {
      throw new Error(
        `Workflow retrieval failed: HTTP ${response.status}`
      );
    }

    const data = await response.json() as {
      workflow_runs?: GitHubWorkflowRun[];
      total_count?: number;
    };

    if (!Array.isArray(data.workflow_runs)) {
      throw new Error(
        "GitHub returned an invalid workflow-run response."
      );
    }

    const runs = data.workflow_runs;

    const successfulRuns = runs.filter(
      run => run.conclusion === "success"
    ).length;

    const failedRuns = runs.filter(
      run => run.conclusion === "failure" ||
        run.conclusion === "timed_out"
    ).length;

    const cancelledRuns = runs.filter(
      run => run.conclusion === "cancelled"
    ).length;

    const inProgressRuns = runs.filter(
      run =>
        run.status === "in_progress" ||
        run.status === "queued" ||
        run.status === "requested"
    ).length;

    if (failedRuns >= this.config.failureCriticalThreshold) {
      this.createAlert(
        fullName,
        "MULTIPLE_FAILURES",
        0,
        "CRITICAL",
        `${failedRuns} workflow failures were found in the inspected runs.`
      );
    } else if (
      failedRuns >= this.config.failureWarningThreshold
    ) {
      this.createAlert(
        fullName,
        "MULTIPLE_FAILURES",
        0,
        "HIGH",
        `${failedRuns} workflow failures were found in the inspected runs.`
      );
    }

    for (const run of runs) {
      if (
        run.conclusion === "failure" ||
        run.conclusion === "timed_out"
      ) {
        this.createAlert(
          fullName,
          "RUN_FAILURE",
          run.id,
          "HIGH",
          `Workflow "${run.name}" failed on branch "${run.head_branch}".`
        );
      }

      if (run.conclusion === "action_required") {
        this.createAlert(
          fullName,
          "ACTION_REQUIRED",
          run.id,
          "MEDIUM",
          `Workflow "${run.name}" requires action.`
        );
      }
    }

    const health: WorkflowHealth =
      failedRuns >= this.config.failureCriticalThreshold
        ? "CRITICAL"
        : failedRuns >= this.config.failureWarningThreshold
          ? "WARNING"
          : "HEALTHY";

    const snapshot: WorkflowSnapshot = {
      repository: fullName,
      checkedAt: new Date().toISOString(),
      totalRuns: runs.length,
      successfulRuns,
      failedRuns,
      cancelledRuns,
      inProgressRuns,
      health
    };

    this.snapshots.set(fullName, snapshot);

    return { ...snapshot };
  }

  getSnapshot(
    repository: string
  ): WorkflowSnapshot | undefined {
    const snapshot = this.snapshots.get(repository);

    return snapshot ? { ...snapshot } : undefined;
  }

  getAllSnapshots(): WorkflowSnapshot[] {
    return [...this.snapshots.values()]
      .map(snapshot => ({ ...snapshot }));
  }

  getAlerts(): WorkflowAlert[] {
    return [...this.alerts.values()]
      .map(alert => ({ ...alert }));
  }

  acknowledgeAlert(
    alertId: string
  ): WorkflowAlert {
    const alert = this.alerts.get(alertId);

    if (!alert) {
      throw new Error("Workflow alert not found.");
    }

    alert.acknowledged = true;

    return { ...alert };
  }

  private getRepositoryAlerts(
    repository: string
  ): WorkflowAlert[] {
    return [...this.alerts.values()]
      .filter(alert => alert.repository === repository)
      .map(alert => ({ ...alert }));
  }

  private createAlert(
    repository: string,
    category: string,
    runId: number,
    severity: WorkflowAlert["severity"],
    message: string
  ): WorkflowAlert {
    const alertId =
      `${repository}:${category}:${runId}`;

    const existing = this.alerts.get(alertId);

    if (existing) {
      return { ...existing };
    }

    const alert: WorkflowAlert = {
      alertId,
      repository,
      workflowName: category,
      runId,
      severity,
      message,
      detectedAt: new Date().toISOString(),
      acknowledged: false
    };

    this.alerts.set(alertId, alert);

    return { ...alert };
  }

  private uniqueAlerts(
    alerts: WorkflowAlert[]
  ): WorkflowAlert[] {
    return [
      ...new Map(
        alerts.map(alert => [alert.alertId, alert])
      ).values()
    ];
  }
}
