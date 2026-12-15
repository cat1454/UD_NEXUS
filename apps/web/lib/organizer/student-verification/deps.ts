import type {
  OrganizerMemberRole,
  StudentVerificationAuditAction,
  StudentVerificationAuditSnapshot,
} from "@ud-nexus/core";
import type { Prisma, PrismaClient } from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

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
}

export type StudentVerificationAuditRecorder = (
  tx: Prisma.TransactionClient,
  entry: StudentVerificationAuditEntry,
) => void | Promise<void>;

export interface OrganizerStudentVerificationDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  /**
   * Ghi bản ghi kiểm toán trong cùng giao dịch CSDL.
   * Bộ ghi chuỗi băm tuần tự (`prev_hash` / `row_hash` + `pg_advisory_xact_lock`) thuộc T-028;
   * T-028 sẽ nối trực tiếp vào cổng này tương tự `AdminEmailDomainDeps.recordAudit` của T-027.
   */
  readonly recordAudit: StudentVerificationAuditRecorder;
}

const noopRecordAudit: StudentVerificationAuditRecorder = () => undefined;

export const defaultOrganizerStudentVerificationDeps: OrganizerStudentVerificationDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  recordAudit: noopRecordAudit,
};
