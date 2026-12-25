// Tạo hoặc cập nhật tài khoản từ danh tính OIDC và cấp huy hiệu theo QT1 (API-02).
import {
  ApiError,
  decideOidcVerification,
  emailDomainOf,
  isConsentRequired,
  type OidcVerificationDecision,
  type VerificationStatus,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import type { OidcIdentity } from "./oidc-provider";
import { grantStaffOnVerification } from "./staff-role";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";
import { isUniqueViolation } from "@/lib/prisma-errors";

const AUTH_PROVIDER = "GOOGLE";
const FULL_NAME_MAX_LENGTH = 150;

type Tx = Prisma.TransactionClient;

/** Danh tính đã qua kiểm tra email_verified. */
export interface VerifiedOidcIdentity extends OidcIdentity {
  readonly email: string;
  readonly emailVerified: true;
}

export interface OidcLoginResult {
  readonly userId: string;
  readonly systemRole: string;
  readonly accountStatus: string;
  readonly isNewUser: boolean;
  readonly verification: OidcVerificationDecision;
  /**
   * Chưa đồng ý CORE_PROCESSING ở phiên bản điều khoản hiện hành: chuyển tới màn hình chấp thuận.
   * Luôn `false` với tài khoản SUSPENDED: phiên hạn chế không gọi được API-03 (403 ACCOUNT_SUSPENDED),
   * nên đưa tới màn hình chấp thuận sẽ kẹt ở đó; người dùng về returnTo và thấy trạng thái bị khóa.
   */
  readonly consentRequired: boolean;
}

/**
 * Chỉ chấp nhận email đã được nhà cung cấp xác minh. Email chưa xác minh có thể là địa chỉ của người
 * khác, nên không tạo tài khoản và không cấp huy hiệu (QT1).
 */
export function requireVerifiedEmail(identity: OidcIdentity): VerifiedOidcIdentity {
  if (!identity.emailVerified || identity.email === null) {
    throw new ApiError("EMAIL_NOT_VERIFIED_BY_PROVIDER");
  }
  return { ...identity, email: identity.email, emailVerified: true };
}

export async function completeOidcLogin(
  prisma: PrismaClient,
  identity: VerifiedOidcIdentity,
  now: Date,
): Promise<OidcLoginResult> {
  try {
    return await prisma.$transaction((tx) => upsertUser(tx, identity, now));
  } catch (error) {
    // Hai lần đăng nhập đầu tiên song song của cùng tài khoản: lần sau thấy bản ghi lần trước vừa tạo.
    if (!isUniqueViolation(error)) throw error;
    try {
      return await prisma.$transaction((tx) => upsertUser(tx, identity, now));
    } catch (retryError) {
      if (!isUniqueViolation(retryError)) throw retryError;
      // Email đã thuộc tài khoản khác (vd. tài khoản Google tạo lại có sub mới).
      throw new ApiError("CONFLICT", {
        message: "Email này đã gắn với một tài khoản khác trên hệ thống.",
        hint: "Liên hệ Quản trị viên Đại học Đà Nẵng để gộp hoặc khôi phục tài khoản.",
        cause: retryError,
      });
    }
  }
}

async function upsertUser(
  tx: Tx,
  identity: VerifiedOidcIdentity,
  now: Date,
): Promise<OidcLoginResult> {
  const initialExisting = await tx.user.findUnique({
    where: {
      authProvider_providerSubject: {
        authProvider: AUTH_PROVIDER,
        providerSubject: identity.subject,
      },
    },
    select: { id: true },
  });

  if (initialExisting !== null) {
    await lockUserIdentityForUpdate(tx, initialExisting.id);
  }

  const existing =
    initialExisting === null
      ? null
      : await tx.user.findUnique({
          where: { id: initialExisting.id },
          select: {
            id: true,
            systemRole: true,
            accountStatus: true,
            verificationStatus: true,
            universityId: true,
          },
        });

  const { decision: verification, accountType } = await decideVerification(tx, identity, existing);
  const grant = verification.granted
    ? {
        universityId: verification.universityId,
        schoolEmail: verification.schoolEmail,
        verificationStatus: "DOMAIN_VERIFIED",
        verifiedAt: now,
      }
    : {};

  const user =
    existing === null
      ? await tx.user.create({
          data: {
            email: identity.email,
            fullName: fullNameOf(identity),
            authProvider: AUTH_PROVIDER,
            providerSubject: identity.subject,
            verificationStatus: "UNVERIFIED",
            ...grant,
          },
          select: { id: true, systemRole: true, accountStatus: true },
        })
      : verification.granted
        ? await tx.user.update({
            where: { id: existing.id },
            data: grant,
            select: { id: true, systemRole: true, accountStatus: true },
          })
        : existing;

  const systemRole =
    verification.granted && accountType !== null && user.accountStatus !== "SUSPENDED"
      ? await grantStaffOnVerification(tx, {
          userId: user.id,
          systemRole: user.systemRole,
          accountType,
          correlationId: null,
          now,
        })
      : user.systemRole;

  const consents = await tx.consentRecord.findMany({
    where: { userId: user.id },
    select: { purpose: true, policyVersion: true, withdrawnAt: true },
  });

  return {
    userId: user.id,
    systemRole,
    accountStatus: user.accountStatus,
    isNewUser: existing === null,
    verification,
    consentRequired: user.accountStatus !== "SUSPENDED" && isConsentRequired(consents),
  };
}

async function decideVerification(
  tx: Tx,
  identity: VerifiedOidcIdentity,
  existing: { id: string; verificationStatus: string; universityId: string | null } | null,
): Promise<{ decision: OidcVerificationDecision; accountType: string | null }> {
  const domain = emailDomainOf(identity.email);
  const match =
    domain === null
      ? null
      : await tx.emailDomain.findFirst({
          where: {
            domain,
            provider: AUTH_PROVIDER,
            isActive: true,
            university: { isActive: true },
          },
          select: { universityId: true, accountType: true },
        });
  const takenBy =
    match === null
      ? null
      : await tx.user.findFirst({
          where: {
            schoolEmail: identity.email,
            ...(existing === null ? {} : { id: { not: existing.id } }),
          },
          select: { id: true },
        });

  const decision = decideOidcVerification({
    email: identity.email,
    emailVerified: identity.emailVerified,
    domainMatch: match,
    current:
      existing === null
        ? null
        : {
            verificationStatus: existing.verificationStatus as VerificationStatus,
            universityId: existing.universityId,
          },
    schoolEmailTakenByOther: takenBy !== null,
  });
  return { decision, accountType: match?.accountType ?? null };
}

function fullNameOf(identity: VerifiedOidcIdentity): string {
  const name = identity.name ?? identity.email.slice(0, identity.email.lastIndexOf("@"));
  return name.slice(0, FULL_NAME_MAX_LENGTH);
}
