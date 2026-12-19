
/**
 * BEAST 3.0
 * Executive Vice President Engine
 *
 * Phase 8 — Authority Verification Gateway
 *
 * Independently verifies identity, organizational role,
 * and delegated authority before consequential reviews.
 *
 * The gateway fails closed when a required provider
 * is unavailable or authority cannot be established.
 */

export type AuthorityAction =
  | "approved"
  | "rejected"
  | "returned";

export interface AuthorityGatewayRequest {
  principalId: string;
  decisionId: string;
  decisionCategory: string;
  routeId: string;
  action: AuthorityAction;
  decisionValue?: number;
}

export interface VerifiedIdentity {
  principalId: string;
  authenticated: boolean;
  verifiedAt: string;
  sessionExpiresAt: string;
}

export interface VerifiedOrganizationalRole {
  principalId: string;
  role: string;
  active: boolean;
}

export interface DelegatedAuthority {
  authorityId: string;
  principalId: string;
  permittedRoles: string[];
  permittedCategories: string[];
  permittedActions: AuthorityAction[];
  effectiveAt: string;
  expiresAt: string;
  revokedAt?: string;
  maximumApprovalValue?: number;
  active: boolean;
}

export interface IdentityVerificationProvider {
  verifyIdentity(
    principalId: string
  ): Promise<VerifiedIdentity>;
}

export interface OrganizationalRoleProvider {
  getActiveRole(
    principalId: string
  ): Promise<VerifiedOrganizationalRole | null>;
}

export interface DelegatedAuthorityProvider {
  findApplicableAuthority(
    principalId: string,
    decisionCategory: string
  ): Promise<DelegatedAuthority | null>;
}

export interface AuthorityGatewayResult {
  authorized: boolean;
  principalId: string;
  authorityId?: string;
  verifiedAt: string;
  reason: string;
  failureCode?: string;
}

export interface AuthorityGatewayOptions {
  now?: () => Date;
  maximumSessionAgeMs?: number;
}

export class AuthorityVerificationGateway {
  private readonly now: () => Date;
  private readonly maximumSessionAgeMs: number;

  constructor(
    private readonly identityProvider:
      IdentityVerificationProvider,
    private readonly roleProvider:
      OrganizationalRoleProvider,
    private readonly authorityProvider:
      DelegatedAuthorityProvider,
    options: AuthorityGatewayOptions = {}
  ) {
    this.now = options.now ?? (() => new Date());

    this.maximumSessionAgeMs =
      options.maximumSessionAgeMs ?? 15 * 60 * 1000;
  }

  async verify(
    request: AuthorityGatewayRequest
  ): Promise<AuthorityGatewayResult> {
    const verifiedAt = this.now().toISOString();

    try {
      if (
        !request.principalId.trim() ||
        !request.decisionId.trim() ||
        !request.decisionCategory.trim() ||
        !request.routeId.trim()
      ) {
        return this.deny(
          request.principalId,
          "Required authority verification information is missing.",
          "INVALID_REQUEST",
          verifiedAt
        );
      }

      const identity =
        await this.identityProvider.verifyIdentity(
          request.principalId
        );

      if (
        !identity.authenticated ||
        identity.principalId !== request.principalId
      ) {
        return this.deny(
          request.principalId,
          "Authenticated identity could not be established.",
          "IDENTITY_NOT_VERIFIED",
          verifiedAt
        );
      }

      const currentTime = this.now().getTime();
      const identityVerifiedAt =
        new Date(identity.verifiedAt).getTime();

      const sessionExpiresAt =
        new Date(identity.sessionExpiresAt).getTime();

      if (
        !Number.isFinite(identityVerifiedAt) ||
        !Number.isFinite(sessionExpiresAt) ||
        identityVerifiedAt > currentTime ||
        currentTime - identityVerifiedAt >
          this.maximumSessionAgeMs ||
        sessionExpiresAt <= currentTime
      ) {
        return this.deny(
          request.principalId,
          "Identity verification is stale or the session has expired.",
          "IDENTITY_EXPIRED",
          verifiedAt
        );
      }

      const role =
        await this.roleProvider.getActiveRole(
          request.principalId
        );

      if (
        !role ||
        !role.active ||
        role.principalId !== request.principalId ||
        !role.role.trim()
      ) {
        return this.deny(
          request.principalId,
          "An active organizational role could not be verified.",
          "ROLE_NOT_VERIFIED",
          verifiedAt
        );
      }

      const authority =
        await this.authorityProvider.findApplicableAuthority(
          request.principalId,
          request.decisionCategory
        );

      if (!authority) {
        return this.deny(
          request.principalId,
          "No applicable delegated authority record was found.",
          "AUTHORITY_NOT_FOUND",
          verifiedAt
        );
      }

      if (
        authority.principalId !== request.principalId ||
        !authority.active
      ) {
        return this.deny(
          request.principalId,
          "Delegated authority is inactive or belongs to another principal.",
          "AUTHORITY_INACTIVE",
          verifiedAt
        );
      }

      if (
        !authority.permittedRoles.includes(role.role)
      ) {
        return this.deny(
          request.principalId,
          "The verified organizational role is outside the delegated authority.",
          "ROLE_OUTSIDE_AUTHORITY",
          verifiedAt
        );
      }

      if (
        !authority.permittedCategories.includes(
          request.decisionCategory
        )
      ) {
        return this.deny(
          request.principalId,
          "The decision category is outside the delegated authority scope.",
          "CATEGORY_OUTSIDE_SCOPE",
          verifiedAt
        );
      }

      if (
        !authority.permittedActions.includes(request.action)
      ) {
        return this.deny(
          request.principalId,
          "The requested review action is not authorized.",
          "ACTION_NOT_AUTHORIZED",
          verifiedAt
        );
      }

      const effectiveAt =
        new Date(authority.effectiveAt).getTime();

      const expiresAt =
        new Date(authority.expiresAt).getTime();

      if (
        !Number.isFinite(effectiveAt) ||
        !Number.isFinite(expiresAt) ||
        effectiveAt > currentTime ||
        expiresAt <= currentTime
      ) {
        return this.deny(
          request.principalId,
          "Delegated authority is outside its effective period.",
          "AUTHORITY_EXPIRED_OR_NOT_EFFECTIVE",
          verifiedAt
        );
      }

      if (authority.revokedAt) {
        const revokedAt =
          new Date(authority.revokedAt).getTime();

        if (
          !Number.isFinite(revokedAt) ||
          revokedAt <= currentTime
        ) {
          return this.deny(
            request.principalId,
            "Delegated authority has been revoked.",
            "AUTHORITY_REVOKED",
            verifiedAt
          );
        }
      }

      if (
        request.decisionValue !== undefined &&
        (
          !Number.isFinite(request.decisionValue) ||
          request.decisionValue < 0
        )
      ) {
        return this.deny(
          request.principalId,
          "Decision value is invalid.",
          "INVALID_DECISION_VALUE",
          verifiedAt
        );
      }

      if (
        request.decisionValue !== undefined &&
        authority.maximumApprovalValue !== undefined &&
        request.decisionValue >
          authority.maximumApprovalValue
      ) {
        return this.deny(
          request.principalId,
          "Decision value exceeds the delegated approval limit.",
          "APPROVAL_LIMIT_EXCEEDED",
          verifiedAt
        );
      }

      return {
        authorized: true,
        principalId: request.principalId,
        authorityId: authority.authorityId,
        verifiedAt,
        reason:
          "Identity, role, delegated authority, and decision scope verified.",
      };
    } catch {
      return this.deny(
        request.principalId,
        "A verification provider failed. Authorization was not granted.",
        "VERIFICATION_PROVIDER_UNAVAILABLE",
        verifiedAt
      );
    }
  }

  private deny(
    principalId: string,
    reason: string,
    failureCode: string,
    verifiedAt: string
  ): AuthorityGatewayResult {
    return {
      authorized: false,
      principalId,
      verifiedAt,
      reason,
      failureCode,
    };
  }
}
