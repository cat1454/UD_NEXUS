import { buildNotifyEvent } from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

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

export interface StudentVerificationNotice {
  readonly userId: string;
  readonly auditId: bigint;
  readonly decision: "VERIFY" | "REJECT";
  readonly reason: string;
  readonly correlationId: string;
}

export type StudentVerificationNotifier = (
  tx: Prisma.TransactionClient,
  notice: StudentVerificationNotice,
) => Promise<void>;

/**
 * Báo kết quả xét cho sinh viên. Lý do từ chối gửi kèm vì sinh viên không xem được ở đâu khác
 * (ADR-51); ghi chú khi xác minh là nội bộ nên chỉ nằm trong nhật ký.
 */
export const notifyStudentVerification: StudentVerificationNotifier = async (tx, notice) => {
  const content =
    notice.decision === "VERIFY"
      ? {
          type: "STUDENT_VERIFIED",
          title: "Hồ sơ sinh viên của bạn đã được xác minh",
          body: "Quản trị viên đã xác minh trường và MSSV của bạn.",
        }
      : {
          type: "STUDENT_VERIFICATION_REJECTED",
          title: "Hồ sơ sinh viên của bạn bị từ chối xác minh",
          body: `Bạn chưa thể tạo hoặc vào đội mới. Xác minh bằng email trường để dùng ngay, hoặc sửa trường và MSSV rồi chờ Quản trị viên xét lại. Lý do: ${notice.reason}`,
        };
  await enqueueEvent(tx, {
    ...buildNotifyEvent({
      aggregateType: "USER",
      aggregateId: notice.userId,
      dedupeKey: `student-verification:${notice.auditId}`,
      eventGroup: "ROLE_EVENTS",
      recipientIds: [notice.userId],
      linkPath: "/teams",
      ...content,
    }),
    correlationId: notice.correlationId,
  });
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
