import type {
  OrganizerMemberRole,
  StudentVerificationAuditAction,
  StudentVerificationAuditSnapshot,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";
import {
  notifyStudentVerification,
  type StudentVerificationNotifier,
} from "@/lib/notifications/student-verification";

export interface StudentVerificationAuditEntry {
  readonly actorId: string;
  readonly actorRole: OrganizerMemberRole;
  readonly action: StudentVerificationAuditAction;
  readonly targetType: "USER";
  readonly targetId: string;
  readonly reason: string | null;
  readonly correlationId: string;
  readonly beforeData: StudentVerificationAuditSnapshot;
  readonly afterData: StudentVerificationAuditSnapshot;
  readonly createdAt?: Date;
}

export type StudentVerificationAuditRecorder = (
  tx: Prisma.TransactionClient,
  entry: StudentVerificationAuditEntry,
) => Promise<{ readonly id: bigint }>;

export interface OrganizerStudentVerificationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  /**
   * Ghi bản ghi kiểm toán trong cùng giao dịch CSDL: lỗi ghi audit làm rollback thay đổi xác minh.
   * Mặc định nối trực tiếp vào bộ ghi chuỗi băm tuần tự `appendAuditLog` của T-028.
   */
  readonly recordAudit: StudentVerificationAuditRecorder;
  /** Báo kết quả cho sinh viên trong cùng giao dịch (ADR-52). */
  readonly notifyStudent: StudentVerificationNotifier;
}

/**
 * Bộ ghi audit thật cho API-106 (T-028, QT12). Chỉ ghi ID, trạng thái tối thiểu hóa và `reason`;
 * `X-Correlation-Id` không phải UUID được chuẩn hóa về `null` qua `toAuditCorrelationId`
 * vì cột `audit_logs.correlation_id` mang kiểu UUID.
 */
export const recordStudentVerificationAudit: StudentVerificationAuditRecorder = async (
  tx,
  entry,
) => {
  const row = await appendAuditLog(tx, {
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    reason: entry.reason,
    correlationId: toAuditCorrelationId(entry.correlationId),
    beforeData: { ...entry.beforeData },
    afterData: { ...entry.afterData },
    createdAt: entry.createdAt,
  });
  return { id: row.id };
};

export const defaultOrganizerStudentVerificationDeps: OrganizerStudentVerificationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: recordStudentVerificationAudit,
  notifyStudent: notifyStudentVerification,
};
