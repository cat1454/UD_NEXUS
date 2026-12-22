// Ghi nhận chấp thuận xử lý dữ liệu cá nhân (QT12, API-03).
import {
  ApiError,
  CONSENT_POLICY_VERSION,
  isConsentRequired,
  planConsentGrants,
  type ConsentPurpose,
} from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

export interface GrantedConsent {
  readonly purpose: string;
  readonly policyVersion: string;
  readonly grantedAt: Date;
}

/**
 * Ghi chấp thuận các mục đích `purposes` ở phiên bản điều khoản hiện hành, trong một transaction.
 * Gửi lại mục đích đang hiệu lực không đổi gì; mục đích đã rút được cấp lại với granted_at mới.
 * Trả mọi chấp thuận đang hiệu lực của người dùng ở phiên bản này.
 */
export async function grantConsents(
  prisma: PrismaClient,
  userId: string,
  purposes: readonly ConsentPurpose[],
  now: Date,
): Promise<GrantedConsent[]> {
  const policyVersion = CONSENT_POLICY_VERSION;
  return prisma.$transaction(async (tx) => {
    const existing = await tx.consentRecord.findMany({
      where: { userId, policyVersion },
      select: { id: true, purpose: true, withdrawnAt: true },
    });
    const plan = planConsentGrants(existing, purposes);

    if (plan.create.length > 0) {
      await tx.consentRecord.createMany({
        data: plan.create.map((purpose) => ({ userId, purpose, policyVersion, grantedAt: now })),
        // Hai request song song cùng mục đích: bản ghi đã có thì giữ nguyên (UNIQUE user, purpose, version).
        skipDuplicates: true,
      });
    }
    if (plan.regrantIds.length > 0) {
      await tx.consentRecord.updateMany({
        where: { id: { in: [...plan.regrantIds] } },
        data: { grantedAt: now, withdrawnAt: null },
      });
    }

    return tx.consentRecord.findMany({
      where: { userId, policyVersion, withdrawnAt: null },
      select: { purpose: true, policyVersion: true, grantedAt: true },
      orderBy: { purpose: "asc" },
    });
  });
}

/** Chặn bằng `CONSENT_REQUIRED` khi người dùng chưa chấp thuận đủ các mục đích bắt buộc (QT12). */
export async function requireConsent(prisma: PrismaClient, userId: string): Promise<void> {
  const records = await prisma.consentRecord.findMany({
    where: { userId },
    select: { purpose: true, policyVersion: true, withdrawnAt: true },
  });
  if (isConsentRequired(records)) throw new ApiError("CONSENT_REQUIRED");
}
