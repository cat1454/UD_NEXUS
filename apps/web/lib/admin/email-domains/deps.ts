import type { EmailDomainAuditAction, EmailDomainAuditSnapshot } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export interface EmailDomainAuditEntry {
  readonly actorId: string;
  readonly actorRole: string;
  readonly action: EmailDomainAuditAction;
  readonly targetType: "EMAIL_DOMAIN";
  readonly targetId: string;
  readonly correlationId: string;
  readonly beforeData: EmailDomainAuditSnapshot | null;
  readonly afterData: EmailDomainAuditSnapshot;
}

export type EmailDomainAuditRecorder = (
  tx: Prisma.TransactionClient,
  entry: EmailDomainAuditEntry,
) => void | Promise<void>;

export interface AdminEmailDomainDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  /**
   * Ghi bản ghi kiểm toán trong cùng giao dịch CSDL: lỗi ghi audit làm rollback thay đổi tên miền.
   * Mặc định nối vào bộ ghi chuỗi băm tuần tự `appendAuditLog` của T-028.
   */
  readonly recordAudit: EmailDomainAuditRecorder;
}

/**
 * Bộ ghi audit thật cho API-121/122 (T-028). Chỉ chuyển ID và bản chụp cấu hình tối thiểu hóa
 * (QT12); X-Correlation-Id không phải UUID thì lưu `null` vì cột `correlation_id` kiểu UUID.
 */
export const recordEmailDomainAudit: EmailDomainAuditRecorder = async (tx, entry) => {
  await appendAuditLog(tx, {
    actorId: entry.actorId,
    actorRole: entry.actorRole,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId,
    correlationId: toAuditCorrelationId(entry.correlationId),
    beforeData: entry.beforeData === null ? null : { ...entry.beforeData },
    afterData: { ...entry.afterData },
  });
};

export const defaultAdminEmailDomainDeps: AdminEmailDomainDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: recordEmailDomainAudit,
};
