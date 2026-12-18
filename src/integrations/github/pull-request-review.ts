
import { GitHubApp } from "./github-app.js";

export type ReviewRisk =
  | "LOW"
  | "MEDIUM"
  | "HIGH"
  | "CRITICAL";

export type ReviewRecommendation =
  | "APPROVE_RECOMMENDED"
  | "REQUEST_CHANGES"
  | "HUMAN_REVIEW_REQUIRED";

export interface PullRequestReviewConfig {
  enabled: boolean;
  maximumFilesToInspect: number;
  maximumPatchCharacters: number;
  requireHumanReviewForHighRisk: boolean;
}

export interface PullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch?: string;
}

export interface PullRequestDetails {
  number: number;
  title: string;
  body: string | null;
  state: string;
  draft: boolean;
  user: {
    login: string;
  };
  html_url: string;
  base: {
    ref: string;
  };
  head: {
    ref: string;
    sha: string;
  };
}

export interface ReviewFinding {
  category:
    | "SENSITIVE_FILE"
    | "LARGE_CHANGE"
    | "SECURITY_PATTERN"
    | "CONFIGURATION_CHANGE"
    | "MISSING_PATCH"
    | "GENERAL";
  severity: ReviewRisk;
  file?: string;
  description: string;
}

export interface PullRequestReviewReport {
  repository: string;
  pullRequestNumber: number;
  title: string;
  reviewedAt: string;
  filesInspected: number;
  additions: number;
  deletions: number;
  risk: ReviewRisk;
  recommendation: ReviewRecommendation;
  findings: ReviewFinding[];
  humanReviewRequired: boolean;
  mergeAuthorized: false;
}

const DEFAULT_CONFIG: PullRequestReviewConfig = {
  enabled: false,
  maximumFilesToInspect: 100,
  maximumPatchCharacters: 500_000,
  requireHumanReviewForHighRisk: true
};

export class PullRequestReview {
  private readonly config: PullRequestReviewConfig;

  constructor(
    private readonly github: GitHubApp,
    config: Partial<PullRequestReviewConfig> = {}
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config
    };

    if (
      !Number.isInteger(this.config.maximumFilesToInspect) ||
      this.config.maximumFilesToInspect < 1 ||
      !Number.isInteger(this.config.maximumPatchCharacters) ||
      this.config.maximumPatchCharacters < 1
    ) {
      throw new Error(
        "Invalid pull request review limits."
      );
    }
  }

  async review(
    repository: string,
    pullRequestNumber: number
  ): Promise<PullRequestReviewReport> {
    if (!this.config.enabled) {
      throw new Error(
        "Pull request review is disabled."
      );
    }

    if (
      !Number.isInteger(pullRequestNumber) ||
      pullRequestNumber < 1
    ) {
      throw new Error(
        "A valid pull request number is required."
      );
    }

    const [owner, name] = repository.split("/");

    if (!owner || !name) {
      throw new Error(
        "Repository must use owner/repository format."
      );
    }

    const token = await this.github.authenticate();

    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token.token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    };

    const baseUrl = "https://api.github.com";

    const detailsResponse = await fetch(
      `${baseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls/${pullRequestNumber}`,
      { headers }
    );

    if (!detailsResponse.ok) {
      throw new Error(
        `Pull request lookup failed: HTTP ${detailsResponse.status}`
      );
    }

    const details =
      await detailsResponse.json() as PullRequestDetails;

    const filesResponse = await fetch(
      `${baseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls/${pullRequestNumber}/files?per_page=100`,
      { headers }
    );

    if (!filesResponse.ok) {
      throw new Error(
        `Pull request file lookup failed: HTTP ${filesResponse.status}`
      );
    }

    const files =
      await filesResponse.json() as PullRequestFile[];

    if (!Array.isArray(files)) {
      throw new Error(
        "GitHub returned an invalid pull request file list."
      );
    }

    const inspectedFiles = files.slice(
      0,
      this.config.maximumFilesToInspect
    );

    const findings: ReviewFinding[] = [];

    let additions = 0;
    let deletions = 0;
    let patchCharacters = 0;

    for (const file of inspectedFiles) {
      additions += file.additions;
      deletions += file.deletions;

      if (this.isSensitiveFile(file.filename)) {
        findings.push({
          category: "SENSITIVE_FILE",
          severity: "HIGH",
          file: file.filename,
          description:
            "This file may contain credentials, secrets or sensitive configuration."
        });
      }

      if (this.isConfigurationFile(file.filename)) {
        findings.push({
          category: "CONFIGURATION_CHANGE",
          severity: "MEDIUM",
          file: file.filename,
          description:
            "Configuration changes require examination against approved organizational policies."
        });
      }

      if (!file.patch) {
        findings.push({
          category: "MISSING_PATCH",
          severity: "MEDIUM",
          file: file.filename,
          description:
            "Patch content is unavailable. This file could not be fully inspected."
        });

        continue;
      }

      patchCharacters += file.patch.length;

      if (
        patchCharacters >
        this.config.maximumPatchCharacters
      ) {
        findings.push({
          category: "MISSING_PATCH",
          severity: "HIGH",
          file: file.filename,
          description:
            "Inspection limit exceeded. Remaining changes require human review."
        });

        break;
      }

      findings.push(
        ...this.inspectPatch(file.filename, file.patch)
      );
    }

    if (
      files.length >
      this.config.maximumFilesToInspect
    ) {
      findings.push({
        category: "LARGE_CHANGE",
        severity: "HIGH",
        description:
          "Pull request exceeds the configured inspection file limit."
      });
    }

    if (additions + deletions > 1000) {
      findings.push({
        category: "LARGE_CHANGE",
        severity: "MEDIUM",
        description:
          "Pull request contains more than 1,000 changed lines."
      });
    }

    const risk = this.calculateRisk(findings);

    const humanReviewRequired =
      details.draft ||
      findings.length > 0 ||
      (
        this.config.requireHumanReviewForHighRisk &&
        (risk === "HIGH" || risk === "CRITICAL")
      );

    const recommendation: ReviewRecommendation =
      risk === "CRITICAL"
        ? "REQUEST_CHANGES"
        : humanReviewRequired
          ? "HUMAN_REVIEW_REQUIRED"
          : "APPROVE_RECOMMENDED";

    return {
      repository,
      pullRequestNumber,
      title: details.title,
      reviewedAt: new Date().toISOString(),
      filesInspected: inspectedFiles.length,
      additions,
      deletions,
      risk,
      recommendation,
      findings,
      humanReviewRequired,
      mergeAuthorized: false
    };
  }

  private inspectPatch(
    filename: string,
    patch: string
  ): ReviewFinding[] {
    const findings: ReviewFinding[] = [];

    const patterns: Array<{
      expression: RegExp;
      description: string;
    }> = [
      {
        expression: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
        description:
          "Possible private cryptographic key in proposed changes."
      },
      {
        expression: /(?:api[_-]?key|access[_-]?token|secret)\s*[:=]\s*["'][^"']{12,}["']/i,
        description:
          "Possible hardcoded credential or secret."
      },
      {
        expression: /(?:password|passwd)\s*[:=]\s*["'][^"']+["']/i,
        description:
          "Possible hardcoded password."
      },
      {
        expression: /eval\s*\(/,
        description:
          "Dynamic code evaluation detected."
      },
      {
        expression: /child_process|execSync\s*\(/,
        description:
          "Process execution functionality detected."
      }
    ];

    for (const pattern of patterns) {
      if (pattern.expression.test(patch)) {
        findings.push({
          category: "SECURITY_PATTERN",
          severity: "HIGH",
          file: filename,
          description: pattern.description
        });
      }
    }

    return findings;
  }

  private isSensitiveFile(filename: string): boolean {
    return /(^|\/)(\.env(?:\..*)?|id_rsa|id_ed25519|credentials(?:\.json)?|secrets?(?:\.json)?|.*\.pem|.*\.key)$/i
      .test(filename);
  }

  private isConfigurationFile(filename: string): boolean {
    return /(^|\/)(config|\.github|\.husky)(\/|$)|\.(ya?ml|toml|ini)$/i
      .test(filename);
  }

  private calculateRisk(
    findings: ReviewFinding[]
  ): ReviewRisk {
    if (
      findings.some(
        finding => finding.severity === "CRITICAL"
      )
    ) {
      return "CRITICAL";
    }

    if (
      findings.some(
        finding => finding.severity === "HIGH"
      )
    ) {
      return "HIGH";
    }

    if (
      findings.some(
        finding => finding.severity === "MEDIUM"
      )
    ) {
      return "MEDIUM";
    }

    return "LOW";
  }
}
