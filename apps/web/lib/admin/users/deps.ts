import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";
import {
  notifyStudentVerification,
  type StudentVerificationNotifier,
} from "@/lib/notifications/student-verification";

export interface AdminUserVerificationAuditEntry {
  readonly actorId: string;
  readonly action: "STUDENT_VERIFIED" | "STUDENT_VERIFICATION_REJECTED";
  readonly targetId: string;
  readonly correlationId: string;
  readonly reason: string;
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
) => Promise<{ readonly id: bigint }>;

export const recordAdminUserVerificationAudit: AdminUserVerificationAuditRecorder = async (
  tx,
  entry,
) => {
  const row = await appendAuditLog(tx, {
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
  return { id: row.id };
};

export interface AdminUserDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly recordAudit: AdminUserVerificationAuditRecorder;
  readonly notifyStudent: StudentVerificationNotifier;
}

export const defaultAdminUserDeps: AdminUserDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: recordAdminUserVerificationAudit,
  notifyStudent: notifyStudentVerification,
};
