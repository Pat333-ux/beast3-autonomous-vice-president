
export type ReleaseStatus =
  | "DRAFT"
  | "PUBLISHED"
  | "PRERELEASE"
  | "BLOCKED"
  | "REVIEW_REQUIRED";

export interface GitHubRelease {
  id: number;
  tag_name: string;
  name: string | null;
  body: string | null;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
  target_commitish: string;
  author: {
    login: string;
  };
}

export interface ReleaseCheck {
  name: string;
  passed: boolean;
  details: string;
}

export interface ManagedRelease {
  repository: string;
  releaseId: number;
  tag: string;
  name: string;
  status: ReleaseStatus;
  author: string;
  url: string;
  checks: ReleaseCheck[];
  blockers: string[];
  detectedAt: string;
}

export interface ReleaseManagerConfig {
  enabled: boolean;
  allowedRepositories: string[];
  requireVerifiedCommit: boolean;
  requireSuccessfulCI: boolean;
  requireHumanApproval: boolean;
  allowedReleaseAuthors: string[];
}

const DEFAULT_CONFIG: ReleaseManagerConfig = {
  enabled: false,
  allowedRepositories: [],
  requireVerifiedCommit: true,
  requireSuccessfulCI: true,
  requireHumanApproval: true,
  allowedReleaseAuthors: []
};

export class ReleaseManager {
  private readonly config: ReleaseManagerConfig;

  private readonly releases = new Map<
    string,
    ManagedRelease
  >();

  constructor(
    config: Partial<ReleaseManagerConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };
  }

  evaluate(
    repository: string,
    release: GitHubRelease,
    evidence: {
      commitVerified: boolean;
      ciSuccessful: boolean;
      humanApprovalVerified: boolean;
    }
  ): ManagedRelease {
    this.assertEnabled();
    this.assertRepositoryAllowed(repository);
    this.validateRelease(release);

    const checks: ReleaseCheck[] = [];
    const blockers: string[] = [];

    const commitCheck =
      !this.config.requireVerifiedCommit ||
      evidence.commitVerified;

    checks.push({
      name: "Commit verification",
      passed: commitCheck,
      details: commitCheck
        ? "Commit verification requirement satisfied."
        : "Release commit has not been verified."
    });

    if (!commitCheck) {
      blockers.push(
        "Verified commit evidence is required."
      );
    }

    const ciCheck =
      !this.config.requireSuccessfulCI ||
      evidence.ciSuccessful;

    checks.push({
      name: "Continuous integration",
      passed: ciCheck,
      details: ciCheck
        ? "CI requirement satisfied."
        : "Successful CI evidence is missing."
    });

    if (!ciCheck) {
      blockers.push(
        "Successful CI evidence is required."
      );
    }

    const authorCheck =
      this.config.allowedReleaseAuthors.length === 0 ||
      this.config.allowedReleaseAuthors.includes(
        release.author.login
      );

    checks.push({
      name: "Release author",
      passed: authorCheck,
      details: authorCheck
        ? "Release author meets configured policy."
        : "Release author is not on the allowlist."
    });

    if (!authorCheck) {
      blockers.push(
        "Release author is not authorized by policy."
      );
    }

    const approvalCheck =
      !this.config.requireHumanApproval ||
      evidence.humanApprovalVerified;

    checks.push({
      name: "Human approval",
      passed: approvalCheck,
      details: approvalCheck
        ? "Human approval requirement satisfied."
        : "Verified human approval is missing."
    });

    if (!approvalCheck) {
      blockers.push(
        "Human approval is required before release authorization."
      );
    }

    if (release.draft) {
      blockers.push(
        "Draft releases cannot be treated as published releases."
      );
    }

    const allChecksPassed =
      checks.every((check) => check.passed);

    let status: ReleaseStatus;

    if (blockers.length > 0) {
      status = "BLOCKED";
    } else if (!allChecksPassed) {
      status = "REVIEW_REQUIRED";
    } else if (release.draft) {
      status = "DRAFT";
    } else if (release.prerelease) {
      status = "PRERELEASE";
    } else {
      status = "PUBLISHED";
    }

    const managed: ManagedRelease = {
      repository,
      releaseId: release.id,
      tag: release.tag_name,
      name: release.name || release.tag_name,
      status,
      author: release.author.login,
      url: release.html_url,
      checks,
      blockers,
      detectedAt: new Date().toISOString()
    };

    this.releases.set(
      this.createKey(repository, release.id),
      managed
    );

    return managed;
  }

  getRelease(
    repository: string,
    releaseId: number
  ): ManagedRelease | undefined {
    this.assertRepositoryAllowed(repository);

    return this.releases.get(
      this.createKey(repository, releaseId)
    );
  }

  listReleases(
    repository?: string
  ): ManagedRelease[] {
    if (repository) {
      this.assertRepositoryAllowed(repository);
    }

    return [...this.releases.values()].filter(
      (release) =>
        !repository ||
        release.repository === repository
    );
  }

  getBlockedReleases(): ManagedRelease[] {
    return this.listReleases().filter(
      (release) => release.status === "BLOCKED"
    );
  }

  private validateRelease(
    release: GitHubRelease
  ): void {
    if (
      !Number.isInteger(release.id) ||
      release.id <= 0
    ) {
      throw new Error("Invalid release ID.");
    }

    if (!release.tag_name.trim()) {
      throw new Error("Release tag is required.");
    }

    if (!release.author?.login?.trim()) {
      throw new Error(
        "Release author information is required."
      );
    }

    if (
      release.published_at !== null &&
      Number.isNaN(Date.parse(release.published_at))
    ) {
      throw new Error(
        "Release publication timestamp is invalid."
      );
    }
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "GitHub release management is disabled."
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
    releaseId: number
  ): string {
    return `${repository}#${releaseId}`;
  }
}
