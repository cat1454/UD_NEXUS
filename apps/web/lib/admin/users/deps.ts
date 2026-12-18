import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export interface AdminUserVerificationAuditEntry {
  readonly actorId: string;
  readonly action: "STUDENT_VERIFIED" | "STUDENT_VERIFICATION_REJECTED";
  readonly targetId: string;
  readonly correlationId: string;
  readonly reason: string | null;
  readonly beforeData: {
    readonly universityId: string | null;
    readonly verificationStatus: "UNVERIFIED";
  };
  readonly afterData: {
    readonly universityId: string | null;
    readonly verificationStatus: "UNVERIFIED" | "MANUALLY_VERIFIED";
    readonly verifiedById: string | null;
  };
  readonly createdAt: Date;
}

export type AdminUserVerificationAuditRecorder = (
  tx: Prisma.TransactionClient,
  entry: AdminUserVerificationAuditEntry,
) => Promise<void>;

export const recordAdminUserVerificationAudit: AdminUserVerificationAuditRecorder = async (
  tx,
  entry,
) => {
  await appendAuditLog(tx, {
    actorId: entry.actorId,
    actorRole: "ADMIN",
    action: entry.action,
    targetType: "USER",
    targetId: entry.targetId,
    reason: entry.reason,
    correlationId: toAuditCorrelationId(entry.correlationId),
    beforeData: { ...entry.beforeData },
    afterData: { ...entry.afterData },
    createdAt: entry.createdAt,
  });
};

export interface AdminUserDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly recordAudit: AdminUserVerificationAuditRecorder;
}

export const defaultAdminUserDeps: AdminUserDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: recordAdminUserVerificationAudit,
};
