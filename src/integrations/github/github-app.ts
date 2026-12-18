
import {
  createPrivateKey,
  createSign
} from "node:crypto";

export interface GitHubAppConfig {
  appId: string;
  installationId: string;
  privateKey: string;
  apiBaseUrl?: string;
  allowedOrganizations: string[];
  allowedRepositories: string[];
  enabled: boolean;
}

export interface GitHubInstallationToken {
  token: string;
  expiresAt: string;
  permissions?: Record<string, string>;
}

export interface GitHubRepository {
  id: number;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string;
  html_url: string;
}

export interface GitHubAppStatus {
  configured: boolean;
  enabled: boolean;
  authenticated: boolean;
  installationId: string | null;
  tokenExpiresAt: string | null;
  lastError: string | null;
}

export class GitHubApp {
  private readonly config: GitHubAppConfig;
  private token?: GitHubInstallationToken;
  private lastError: string | null = null;

  constructor(config: GitHubAppConfig) {
    this.config = {
      ...config,
      allowedOrganizations: [
        ...config.allowedOrganizations
      ],
      allowedRepositories: [
        ...config.allowedRepositories
      ],
      apiBaseUrl:
        config.apiBaseUrl ??
        "https://api.github.com"
    };

    if (
      !config.appId ||
      !config.installationId ||
      !config.privateKey
    ) {
      throw new Error(
        "GitHub App ID, installation ID and private key are required."
      );
    }

    if (
      !/^\d+$/.test(config.appId) ||
      !/^\d+$/.test(config.installationId)
    ) {
      throw new Error(
        "GitHub App and installation IDs must be numeric."
      );
    }

    if (
      !this.config.apiBaseUrl?.startsWith("https://")
    ) {
      throw new Error(
        "GitHub API endpoint must use HTTPS."
      );
    }
  }

  async authenticate(): Promise<GitHubInstallationToken> {
    this.assertEnabled();

    const now = Date.now();

    if (
      this.token &&
      Date.parse(this.token.expiresAt) >
        now + 60_000
    ) {
      return { ...this.token };
    }

    try {
      const jwt = this.createAppJwt();

      const response = await fetch(
        `${this.config.apiBaseUrl}/app/installations/${this.config.installationId}/access_tokens`,
        {
          method: "POST",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${jwt}`,
            "X-GitHub-Api-Version": "2022-11-28"
          }
        }
      );

      if (!response.ok) {
        throw new Error(
          `GitHub token request failed: HTTP ${response.status}`
        );
      }

      const data = await response.json() as {
        token?: string;
        expires_at?: string;
        permissions?: Record<string, string>;
      };

      if (
        !data.token ||
        !data.expires_at ||
        !Number.isFinite(Date.parse(data.expires_at))
      ) {
        throw new Error(
          "GitHub returned an invalid installation token response."
        );
      }

      this.token = {
        token: data.token,
        expiresAt: data.expires_at,
        permissions: data.permissions
      };

      this.lastError = null;

      return { ...this.token };
    } catch (error) {
      this.token = undefined;
      this.lastError =
        error instanceof Error
          ? error.message
          : "Unknown GitHub authentication error.";

      throw error;
    }
  }

  async listRepositories(): Promise<GitHubRepository[]> {
    const token = await this.authenticate();

    const response = await fetch(
      `${this.config.apiBaseUrl}/installation/repositories?per_page=100`,
      {
        headers: this.headers(token.token)
      }
    );

    if (!response.ok) {
      throw new Error(
        `Repository listing failed: HTTP ${response.status}`
      );
    }

    const data = await response.json() as {
      repositories?: GitHubRepository[];
    };

    return (data.repositories ?? []).filter(
      repository => this.isRepositoryAllowed(
        repository.full_name
      )
    );
  }

  async getRepository(
    owner: string,
    repository: string
  ): Promise<GitHubRepository> {
    const fullName = `${owner}/${repository}`;

    if (!this.isRepositoryAllowed(fullName)) {
      throw new Error(
        `Repository is outside the approved access list: ${fullName}`
      );
    }

    const token = await this.authenticate();

    const response = await fetch(
      `${this.config.apiBaseUrl}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}`,
      {
        headers: this.headers(token.token)
      }
    );

    if (!response.ok) {
      throw new Error(
        `Repository lookup failed: HTTP ${response.status}`
      );
    }

    return await response.json() as GitHubRepository;
  }

  isRepositoryAllowed(fullName: string): boolean {
    const normalized = fullName.toLowerCase();

    if (
      this.config.allowedRepositories.some(
        item => item.toLowerCase() === normalized
      )
    ) {
      return true;
    }

    const owner = fullName.split("/")[0]?.toLowerCase();

    return this.config.allowedOrganizations.some(
      organization =>
        organization.toLowerCase() === owner
    );
  }

  getStatus(): GitHubAppStatus {
    return {
      configured: Boolean(
        this.config.appId &&
        this.config.installationId &&
        this.config.privateKey
      ),
      enabled: this.config.enabled,
      authenticated: Boolean(
        this.token &&
        Date.parse(this.token.expiresAt) > Date.now()
      ),
      installationId: this.config.installationId,
      tokenExpiresAt: this.token?.expiresAt ?? null,
      lastError: this.lastError
    };
  }

  clearToken(): void {
    this.token = undefined;
  }

  private createAppJwt(): string {
    const issuedAt = Math.floor(Date.now() / 1000);
    const header = {
      alg: "RS256",
      typ: "JWT"
    };

    const payload = {
      iat: issuedAt - 60,
      exp: issuedAt + 8 * 60,
      iss: this.config.appId
    };

    const encode = (value: object): string =>
      Buffer.from(JSON.stringify(value))
        .toString("base64url");

    const unsigned =
      `${encode(header)}.${encode(payload)}`;

    const privateKey = createPrivateKey(
      this.config.privateKey
    );

    const signer = createSign("RSA-SHA256");
    signer.update(unsigned);
    signer.end();

    const signature = signer
      .sign(privateKey)
      .toString("base64url");

    return `${unsigned}.${signature}`;
  }

  private headers(token: string): HeadersInit {
    return {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28"
    };
  }

  private assertEnabled(): void {
    if (!this.config.enabled) {
      throw new Error(
        "GitHub integration is disabled."
      );
    }
  }
}
