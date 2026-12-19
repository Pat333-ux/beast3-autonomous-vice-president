
import type {
  DecisionCategory,
} from "./decision-types";

export type AuthorityVerificationStatus =
  | "verified"
  | "identity_not_verified"
  | "role_not_verified"
  | "authority_not_found"
  | "authority_expired"
  | "authority_revoked"
  | "scope_not_permitted"
  | "insufficient_approval_authority"
  | "verification_unavailable";

export interface AuthenticatedPrincipal {
  subjectId: string;
  authenticationProvider: string;
  authenticatedAt: string;
  sessionId: string;
}

export interface DelegatedAuthorityRecord {
  authorityId: string;
  principalId: string;
  role: string;
  permittedCategories: DecisionCategory[];
  maximumApprovalCount: number;
  effectiveAt: string;
  expiresAt?: string;
  revokedAt?: string;
  revoked: boolean;
}

export interface AuthorityVerificationRequest {
  principal: AuthenticatedPrincipal;
  decisionCategory: DecisionCategory;
  requiredApprovalCount: number;
}

export interface AuthorityVerificationResult {
  verified: boolean;
  status: AuthorityVerificationStatus;
  principalId: string;
  role?: string;
  authorityId?: string;
  verifiedAt: string;
  explanation: string;
}

export interface IdentityVerificationProvider {
  verify(
    principal: AuthenticatedPrincipal
  ): Promise<boolean>;
}

export interface OrganizationalRoleProvider {
  getRole(
    principalId: string
  ): Promise<string | undefined>;
}

export interface DelegatedAuthorityProvider {
  getActiveAuthorities(
    principalId: string
  ): Promise<DelegatedAuthorityRecord[]>;
}

export interface AuthorityVerificationOptions {
  identityProvider: IdentityVerificationProvider;
  roleProvider: OrganizationalRoleProvider;
  authorityProvider: DelegatedAuthorityProvider;
  clock?: () => Date;
}

export class AuthorityVerificationService {
  private readonly identityProvider: IdentityVerificationProvider;
  private readonly roleProvider: OrganizationalRoleProvider;
  private readonly authorityProvider: DelegatedAuthorityProvider;
  private readonly clock: () => Date;

  constructor(options: AuthorityVerificationOptions) {
    this.identityProvider = options.identityProvider;
    this.roleProvider = options.roleProvider;
    this.authorityProvider = options.authorityProvider;
    this.clock = options.clock ?? (() => new Date());
  }

  async verify(
    request: AuthorityVerificationRequest
  ): Promise<AuthorityVerificationResult> {
    const verifiedAt = this.clock().toISOString();

    if (!this.isValidPrincipal(request.principal)) {
      return this.result(
        request.principal?.subjectId ?? "",
        "identity_not_verified",
        verifiedAt,
        "Authenticated principal information is incomplete."
      );
    }

    if (
      !Number.isInteger(request.requiredApprovalCount) ||
      request.requiredApprovalCount < 1
    ) {
      return this.result(
        request.principal.subjectId,
        "insufficient_approval_authority",
        verifiedAt,
        "A valid approval requirement must be supplied."
      );
    }

    let identityVerified: boolean;

    try {
      identityVerified = await this.identityProvider.verify(
        request.principal
      );
    } catch {
      return this.result(
        request.principal.subjectId,
        "verification_unavailable",
        verifiedAt,
        "Identity verification provider could not be reached."
      );
    }

    if (!identityVerified) {
      return this.result(
        request.principal.subjectId,
        "identity_not_verified",
        verifiedAt,
        "The identity provider did not verify this principal."
      );
    }

    let verifiedRole: string | undefined;

    try {
      verifiedRole = await this.roleProvider.getRole(
        request.principal.subjectId
      );
    } catch {
      return this.result(
        request.principal.subjectId,
        "verification_unavailable",
        verifiedAt,
        "Organizational role verification is unavailable."
      );
    }

    if (!verifiedRole) {
      return this.result(
        request.principal.subjectId,
        "role_not_verified",
        verifiedAt,
        "No verified organizational role was found."
      );
    }

    let authorities: DelegatedAuthorityRecord[];

    try {
      authorities =
        await this.authorityProvider.getActiveAuthorities(
          request.principal.subjectId
        );
    } catch {
      return this.result(
        request.principal.subjectId,
        "verification_unavailable",
        verifiedAt,
        "Delegated authority records could not be retrieved."
      );
    }

    const now = this.clock().getTime();

    const matchingAuthority = authorities.find((authority) => {
      if (authority.principalId !== request.principal.subjectId) {
        return false;
      }

      if (authority.role !== verifiedRole) {
        return false;
      }

      if (authority.revoked || authority.revokedAt) {
        return false;
      }

      const effectiveAt = Date.parse(authority.effectiveAt);

      if (!Number.isFinite(effectiveAt) || effectiveAt > now) {
        return false;
      }

      if (authority.expiresAt) {
        const expiresAt = Date.parse(authority.expiresAt);

        if (!Number.isFinite(expiresAt) || expiresAt <= now) {
          return false;
        }
      }

      if (
        !authority.permittedCategories.includes(
          request.decisionCategory
        )
      ) {
        return false;
      }

      if (
        authority.maximumApprovalCount <
        request.requiredApprovalCount
      ) {
        return false;
      }

      return true;
    });

    if (!matchingAuthority) {
      return this.result(
        request.principal.subjectId,
        "authority_not_found",
        verifiedAt,
        "No active delegated authority matches this decision."
      );
    }

    return {
      verified: true,
      status: "verified",
      principalId: request.principal.subjectId,
      role: verifiedRole,
      authorityId: matchingAuthority.authorityId,
      verifiedAt,
      explanation:
        "Identity, organizational role, and delegated authority were verified by their configured providers.",
    };
  }

  private isValidPrincipal(
    principal: AuthenticatedPrincipal
  ): boolean {
    if (!principal) {
      return false;
    }

    const fields = [
      principal.subjectId,
      principal.authenticationProvider,
      principal.sessionId,
      principal.authenticatedAt,
    ];

    if (
      fields.some(
        (value) =>
          typeof value !== "string" || value.trim().length === 0
      )
    ) {
      return false;
    }

    const authenticatedAt = Date.parse(
      principal.authenticatedAt
    );

    return (
      Number.isFinite(authenticatedAt) &&
      authenticatedAt <= this.clock().getTime()
    );
  }

  private result(
    principalId: string,
    status: AuthorityVerificationStatus,
    verifiedAt: string,
    explanation: string
  ): AuthorityVerificationResult {
    return {
      verified: false,
      status,
      principalId,
      verifiedAt,
      explanation,
    };
  }
}
