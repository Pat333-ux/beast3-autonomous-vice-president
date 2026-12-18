
import { GitHubApp } from "./github-app.js";

export type RepositoryHealth =
  | "HEALTHY"
  | "WARNING"
  | "CRITICAL"
  | "UNKNOWN";

export interface RepositorySnapshot {
  repository: string;
  branch: string;
  private: boolean;
  lastCheckedAt: string;
  health: RepositoryHealth;
  openIssues: number;
  openPullRequests: number;
  defaultBranch: string;
  archived: boolean;
  disabled: boolean;
}

export interface RepositoryAlert {
  alertId: string;
  repository: string;
  severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  category:
    | "REPOSITORY_DISABLED"
    | "REPOSITORY_ARCHIVED"
    | "DEFAULT_BRANCH_CHANGED"
    | "HIGH_OPEN_ISSUE_COUNT"
    | "MONITORING_FAILURE";
  message: string;
  detectedAt: string;
  acknowledged: boolean;
}

export interface RepositoryMonitorConfig {
  enabled: boolean;
  maximumOpenIssuesWarning: number;
  maximumOpenIssuesCritical: number;
  monitoringIntervalMinutes: number;
}

export interface RepositoryMonitorReport {
  checkedAt: string;
  repositoriesChecked: number;
  healthy: number;
  warnings: number;
  critical: number;
  unknown: number;
  alerts: RepositoryAlert[];
}

interface GitHubRepositoryResponse {
  full_name: string;
  default_branch: string;
  private: boolean;
  archived: boolean;
  disabled: boolean;
}

interface GitHubCountResponse {
  total_count: number;
}

const DEFAULT_CONFIG: RepositoryMonitorConfig = {
  enabled: false,
  maximumOpenIssuesWarning: 25,
  maximumOpenIssuesCritical: 100,
  monitoringIntervalMinutes: 60
};

export class RepositoryMonitor {
  private readonly config: RepositoryMonitorConfig;

  private readonly snapshots = new Map<
    string,
    RepositorySnapshot
  >();

  private readonly alerts = new Map<
    string,
    RepositoryAlert
  >();

  private previousBranches = new Map<string, string>();

  constructor(
    private readonly github: GitHubApp,
    config: Partial<RepositoryMonitorConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    if (
      !Number.isFinite(this.config.maximumOpenIssuesWarning) ||
      !Number.isFinite(this.config.maximumOpenIssuesCritical) ||
      this.config.maximumOpenIssuesWarning < 0 ||
      this.config.maximumOpenIssuesCritical <
        this.config.maximumOpenIssuesWarning ||
      !Number.isFinite(this.config.monitoringIntervalMinutes) ||
      this.config.monitoringIntervalMinutes <= 0
    ) {
      throw new Error(
        "Invalid repository monitoring configuration."
      );
    }
  }

  async runMonitoringCycle(): Promise<RepositoryMonitorReport> {
    if (!this.config.enabled) {
      throw new Error(
        "Repository monitoring is disabled."
      );
    }

    const checkedAt = new Date().toISOString();
    const repositories = await this.github.listRepositories();

    const cycleAlerts: RepositoryAlert[] = [];

    let healthy = 0;
    let warnings = 0;
    let critical = 0;
    let unknown = 0;

    for (const repository of repositories) {
      try {
        const snapshot = await this.inspectRepository(
          repository.full_name
        );

        this.snapshots.set(
          repository.full_name,
          snapshot
        );

        if (snapshot.health === "HEALTHY") healthy++;
        if (snapshot.health === "WARNING") warnings++;
        if (snapshot.health === "CRITICAL") critical++;
        if (snapshot.health === "UNKNOWN") unknown++;

        cycleAlerts.push(
          ...this.getRepositoryAlerts(repository.full_name)
        );
      } catch (error) {
        unknown++;

        cycleAlerts.push(
          this.createAlert(
            repository.full_name,
            "HIGH",
            "MONITORING_FAILURE",
            error instanceof Error
              ? error.message
              : "Unknown monitoring failure."
          )
        );
      }
    }

    return {
      checkedAt,
      repositoriesChecked: repositories.length,
      healthy,
      warnings,
      critical,
      unknown,
      alerts: this.uniqueAlerts(cycleAlerts)
    };
  }

  async inspectRepository(
    fullName: string
  ): Promise<RepositorySnapshot> {
    const [owner, name] = fullName.split("/");

    if (!owner || !name) {
      throw new Error(
        "Repository must use owner/repository format."
      );
    }

    const repository =
      await this.github.getRepository(owner, name);

    const token = await this.github.authenticate();

    const baseUrl = "https://api.github.com";

    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token.token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const [issuesResponse, pullsResponse] =
      await Promise.all([
        fetch(
          `${baseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/issues?state=open&per_page=100`,
          { headers }
        ),
        fetch(
          `${baseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls?state=open&per_page=100`,
          { headers }
        )
      ]);

    if (!issuesResponse.ok || !pullsResponse.ok) {
      throw new Error(
        "Unable to retrieve repository activity."
      );
    }

    const issues = await issuesResponse.json() as unknown[];
    const pulls = await pullsResponse.json() as unknown[];

    const openIssues = issues.filter(item => {
      const issue = item as { pull_request?: unknown };
      return !issue.pull_request;
    }).length;

    const openPullRequests = pulls.length;

    const previousBranch =
      this.previousBranches.get(fullName);

    if (
      previousBranch &&
      previousBranch !== repository.default_branch
    ) {
      this.createAlert(
        fullName,
        "HIGH",
        "DEFAULT_BRANCH_CHANGED",
        `Default branch changed from ${previousBranch} to ${repository.default_branch}.`
      );
    }

    this.previousBranches.set(
      fullName,
      repository.default_branch
    );

    if (repository.disabled) {
      this.createAlert(
        fullName,
        "CRITICAL",
        "REPOSITORY_DISABLED",
        "Repository is disabled on GitHub."
      );
    }

    if (repository.archived) {
      this.createAlert(
        fullName,
        "MEDIUM",
        "REPOSITORY_ARCHIVED",
        "Repository has been archived."
      );
    }

    if (
      openIssues >=
      this.config.maximumOpenIssuesCritical
    ) {
      this.createAlert(
        fullName,
        "HIGH",
        "HIGH_OPEN_ISSUE_COUNT",
        `Repository has ${openIssues} open issues.`
      );
    } else if (
      openIssues >=
      this.config.maximumOpenIssuesWarning
    ) {
      this.createAlert(
        fullName,
        "MEDIUM",
        "HIGH_OPEN_ISSUE_COUNT",
        `Repository has ${openIssues} open issues.`
      );
    }

    const health: RepositoryHealth =
      repository.disabled
        ? "CRITICAL"
        : repository.archived ||
          openIssues >= this.config.maximumOpenIssuesWarning
          ? "WARNING"
          : "HEALTHY";

    return {
      repository: repository.full_name,
      branch: repository.default_branch,
      private: repository.private,
      lastCheckedAt: new Date().toISOString(),
      health,
      openIssues,
      openPullRequests,
      defaultBranch: repository.default_branch,
      archived: repository.archived,
      disabled: repository.disabled
    };
  }

  getSnapshot(
    repository: string
  ): RepositorySnapshot | undefined {
    const snapshot = this.snapshots.get(repository);

    return snapshot ? { ...snapshot } : undefined;
  }

  getAllSnapshots(): RepositorySnapshot[] {
    return [...this.snapshots.values()]
      .map(snapshot => ({ ...snapshot }));
  }

  getAlerts(): RepositoryAlert[] {
    return [...this.alerts.values()]
      .map(alert => ({ ...alert }));
  }

  acknowledgeAlert(
    alertId: string
  ): RepositoryAlert {
    const alert = this.alerts.get(alertId);

    if (!alert) {
      throw new Error("Repository alert not found.");
    }

    alert.acknowledged = true;

    return { ...alert };
  }

  private getRepositoryAlerts(
    repository: string
  ): RepositoryAlert[] {
    return [...this.alerts.values()]
      .filter(alert => alert.repository === repository)
      .map(alert => ({ ...alert }));
  }

  private createAlert(
    repository: string,
    severity: RepositoryAlert["severity"],
    category: RepositoryAlert["category"],
    message: string
  ): RepositoryAlert {
    const alertId = [
      repository,
      category,
      severity
    ].join(":");

    const existing = this.alerts.get(alertId);

    if (existing) {
      return { ...existing };
    }

    const alert: RepositoryAlert = {
      alertId,
      repository,
      severity,
      category,
      message,
      detectedAt: new Date().toISOString(),
      acknowledged: false
    };

    this.alerts.set(alertId, alert);

    return { ...alert };
  }

  private uniqueAlerts(
    alerts: RepositoryAlert[]
  ): RepositoryAlert[] {
    return [
      ...new Map(
        alerts.map(alert => [alert.alertId, alert])
      ).values()
    ];
  }
}
