
export type IssueState = "open" | "closed";

export type IssuePriority =
  | "LOW"
  | "NORMAL"
  | "HIGH"
  | "CRITICAL";

export type IssueCategory =
  | "BUG"
  | "SECURITY"
  | "GOVERNANCE"
  | "OPERATIONS"
  | "COMPLIANCE"
  | "FEATURE"
  | "OTHER";

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  body: string | null;
  state: IssueState;
  html_url: string;
  created_at: string;
  updated_at: string;
  labels: Array<{
    name: string;
  }>;
  assignees: Array<{
    login: string;
  }>;
}

export interface ManagedIssue {
  repository: string;
  issueNumber: number;
  title: string;
  state: IssueState;
  priority: IssuePriority;
  category: IssueCategory;
  assignees: string[];
  url: string;
  detectedAt: string;
  requiresExecutiveReview: boolean;
  reviewReasons: string[];
}

export interface IssueManagerConfig {
  enabled: boolean;
  allowedRepositories: string[];
  securityLabels: string[];
  criticalLabels: string[];
  highPriorityLabels: string[];
}

const DEFAULT_CONFIG: IssueManagerConfig = {
  enabled: false,
  allowedRepositories: [],
  securityLabels: ["security", "vulnerability"],
  criticalLabels: ["critical", "production-outage"],
  highPriorityLabels: ["high-priority", "urgent"]
};

export class IssueManager {
  private readonly config: IssueManagerConfig;

  private readonly issues = new Map<
    string,
    ManagedIssue
  >();

  constructor(
    config: Partial<IssueManagerConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  ingest(
    repository: string,
    issue: GitHubIssue
  ): ManagedIssue {
    this.assertEnabled();
    this.assertRepositoryAllowed(repository);
    this.validateIssue(issue);

    const labels = issue.labels.map((label) =>
      label.name.toLowerCase()
    );

    const category = this.classify(labels);
    const priority = this.determinePriority(labels);

    const reviewReasons: string[] = [];

    if (category === "SECURITY") {
      reviewReasons.push(
        "Security-related issue requires review."
      );
    }

    if (priority === "CRITICAL") {
      reviewReasons.push(
        "Critical priority requires executive attention."
      );
    }

    if (category === "COMPLIANCE") {
      reviewReasons.push(
        "Compliance-related issue requires review."
      );
    }

    const managed: ManagedIssue = {
      repository,
      issueNumber: issue.number,
      title: issue.title,
      state: issue.state,
      priority,
      category,
      assignees: issue.assignees.map(
        (assignee) => assignee.login
      ),
      url: issue.html_url,
      detectedAt: new Date().toISOString(),
      requiresExecutiveReview:
        reviewReasons.length > 0,
      reviewReasons
    };

    this.issues.set(
      this.createKey(repository, issue.number),
      managed
    );

    return managed;
  }

  getIssue(
    repository: string,
    issueNumber: number
  ): ManagedIssue | undefined {
    this.assertRepositoryAllowed(repository);

    return this.issues.get(
      this.createKey(repository, issueNumber)
    );
  }

  listIssues(
    filters: {
      state?: IssueState;
      priority?: IssuePriority;
      category?: IssueCategory;
      requiresExecutiveReview?: boolean;
    } = {}
  ): ManagedIssue[] {
    return [...this.issues.values()].filter(
      (issue) => {
        if (
          filters.state &&
          issue.state !== filters.state
        ) {
          return false;
        }

        if (
          filters.priority &&
          issue.priority !== filters.priority
        ) {
          return false;
        }

        if (
          filters.category &&
          issue.category !== filters.category
        ) {
          return false;
        }

        if (
          filters.requiresExecutiveReview !== undefined &&
          issue.requiresExecutiveReview !==
            filters.requiresExecutiveReview
        ) {
          return false;
        }

        return true;
      }
    );
  }

  getExecutiveReviewQueue(): ManagedIssue[] {
    return this.listIssues({
      requiresExecutiveReview: true
    }).sort((a, b) => {
      const rank: Record<IssuePriority, number> = {
        CRITICAL: 4,
        HIGH: 3,
        NORMAL: 2,
        LOW: 1
      };

      return rank[b.priority] - rank[a.priority];
    });
  }

  getSummary(): {
    total: number;
    open: number;
    closed: number;
    critical: number;
    executiveReviewRequired: number;
  } {
    const issues = [...this.issues.values()];

    return {
      total: issues.length,
      open: issues.filter(
        (issue) => issue.state === "open"
      ).length,
      closed: issues.filter(
        (issue) => issue.state === "closed"
      ).length,
      critical: issues.filter(
        (issue) => issue.priority === "CRITICAL"
      ).length,
      executiveReviewRequired: issues.filter(
        (issue) => issue.requiresExecutiveReview
      ).length
    };
  }

  private classify(
    labels: string[]
  ): IssueCategory {
    if (
      labels.some((label) =>
        this.config.securityLabels.includes(label)
      )
    ) {
      return "SECURITY";
    }

    if (
      labels.some((label) =>
        label.includes("compliance")
      )
    ) {
      return "COMPLIANCE";
    }

    if (
      labels.some((label) =>
        label.includes("governance")
      )
    ) {
      return "GOVERNANCE";
    }

    if (
      labels.some((label) =>
        label.includes("operation")
      )
    ) {
      return "OPERATIONS";
    }

    if (
      labels.some((label) =>
        label.includes("bug")
      )
    ) {
      return "BUG";
    }

    if (
      labels.some((label) =>
        label.includes("feature")
      )
    ) {
      return "FEATURE";
    }

    return "OTHER";
  }

  private determinePriority(
    labels: string[]
  ): IssuePriority {
    if (
      labels.some((label) =>
        this.config.criticalLabels.includes(label)
      )
    ) {
      return "CRITICAL";
    }

    if (
      labels.some((label) =>
        this.config.highPriorityLabels.includes(label)
      )
    ) {
      return "HIGH";
    }

    if (labels.includes("low-priority")) {
      return "LOW";
    }

    return "NORMAL";
  }

  private validateIssue(
    issue: GitHubIssue
  ): void {
    if (
      !Number.isInteger(issue.number) ||
      issue.number <= 0
    ) {
      throw new Error("Invalid GitHub issue number.");
    }

    if (!issue.title.trim()) {
      throw new Error("Issue title is required.");
    }

    if (
      issue.state !== "open" &&
      issue.state !== "closed"
    ) {
      throw new Error("Invalid issue state.");
    }

    if (
      !Array.isArray(issue.labels) ||
      !Array.isArray(issue.assignees)
    ) {
      throw new Error(
        "Issue labels and assignees must be arrays."
      );
    }
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "GitHub issue management is disabled."
      );
    }
  }

  private assertRepositoryAllowed(
    repository: string
  ): void {
    if (
      !this.config.allowedRepositories.includes(
        repository
      )
    ) {
      throw new Error(
        `Repository is not authorized: ${repository}`
      );
    }
  }

  private createKey(
    repository: string,
    issueNumber: number
  ): string {
    return `${repository}#${issueNumber}`;
  }
}
