
import { createHash } from "node:crypto";

export type CommitVerificationStatus =
  | "VERIFIED"
  | "UNVERIFIED"
  | "REJECTED";

export interface CommitRecord {
  repository: string;
  sha: string;
  author: string;
  committer: string;
  message: string;
  timestamp: string;
  verifiedSignature: boolean;
  parentShas: string[];
}

export interface CommitVerificationResult {
  repository: string;
  commitSha: string;
  status: CommitVerificationStatus;
  checks: {
    validSha: boolean;
    validRepository: boolean;
    validTimestamp: boolean;
    authorPresent: boolean;
    signatureVerified: boolean;
    parentReferencesValid: boolean;
  };
  verificationHash: string;
  reasons: string[];
  verifiedAt: string;
}

export interface CommitVerificationPolicy {
  requireVerifiedSignature: boolean;
  allowedRepositories: string[];
  maximumMessageLength: number;
}

const DEFAULT_POLICY: CommitVerificationPolicy = {
  requireVerifiedSignature: true,
  allowedRepositories: [],
  maximumMessageLength: 5000
};

export class CommitVerification {
  private readonly policy: CommitVerificationPolicy;

  constructor(
    policy: Partial<CommitVerificationPolicy> = {}
  ) {
    this.policy = {
      ...DEFAULT_POLICY,
      ...policy
    };
  }

  verify(
    commit: CommitRecord
  ): CommitVerificationResult {
    const reasons: string[] = [];

    const validSha = /^[a-f0-9]{40}$/i.test(
      commit.sha
    );

    const validRepository =
      this.isRepositoryAllowed(commit.repository);

    const validTimestamp =
      !Number.isNaN(Date.parse(commit.timestamp));

    const authorPresent =
      Boolean(commit.author.trim()) &&
      Boolean(commit.committer.trim());

    const signatureVerified =
      commit.verifiedSignature === true;

    const parentReferencesValid =
      Array.isArray(commit.parentShas) &&
      commit.parentShas.every(
        (sha) => /^[a-f0-9]{40}$/i.test(sha)
      );

    if (!validSha) {
      reasons.push("Commit SHA is invalid.");
    }

    if (!validRepository) {
      reasons.push(
        "Repository is not in the configured allowlist."
      );
    }

    if (!validTimestamp) {
      reasons.push("Commit timestamp is invalid.");
    }

    if (!authorPresent) {
      reasons.push(
        "Commit author or committer information is missing."
      );
    }

    if (
      this.policy.requireVerifiedSignature &&
      !signatureVerified
    ) {
      reasons.push(
        "A verified commit signature is required."
      );
    }

    if (!parentReferencesValid) {
      reasons.push(
        "One or more parent commit references are invalid."
      );
    }

    if (
      commit.message.length >
      this.policy.maximumMessageLength
    ) {
      reasons.push(
        "Commit message exceeds the configured limit."
      );
    }

    const checks = {
      validSha,
      validRepository,
      validTimestamp,
      authorPresent,
      signatureVerified,
      parentReferencesValid
    };

    const rejected =
      !validSha ||
      !validRepository ||
      !validTimestamp ||
      !authorPresent ||
      !parentReferencesValid ||
      commit.message.length >
        this.policy.maximumMessageLength;

    const signatureMissing =
      this.policy.requireVerifiedSignature &&
      !signatureVerified;

    const status: CommitVerificationStatus =
      rejected
        ? "REJECTED"
        : signatureMissing
          ? "UNVERIFIED"
          : "VERIFIED";

    const verificationHash = createHash("sha256")
      .update(
        JSON.stringify({
          repository: commit.repository,
          sha: commit.sha,
          author: commit.author,
          committer: commit.committer,
          timestamp: commit.timestamp,
          checks,
          status
        })
      )
      .digest("hex");

    return {
      repository: commit.repository,
      commitSha: commit.sha,
      status,
      checks,
      verificationHash,
      reasons,
      verifiedAt: new Date().toISOString()
    };
  }

  private isRepositoryAllowed(
    repository: string
  ): boolean {
    if (!repository.trim()) {
      return false;
    }

    return (
      this.policy.allowedRepositories.length > 0 &&
      this.policy.allowedRepositories.includes(
        repository
      )
    );
  }
}
