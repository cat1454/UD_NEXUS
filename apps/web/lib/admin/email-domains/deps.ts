import type { EmailDomainAuditAction, EmailDomainAuditSnapshot } from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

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
   * Ghi bản ghi kiểm toán trong cùng giao dịch CSDL.
   * Bảng `audit_logs` và bộ ghi chuỗi băm tuần tự thuộc T-023/T-028; T-028 nối trực tiếp vào cổng này.
   */
  readonly recordAudit: EmailDomainAuditRecorder;
}

const noopRecordAudit: EmailDomainAuditRecorder = () => undefined;

export const defaultAdminEmailDomainDeps: AdminEmailDomainDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: noopRecordAudit,
};
