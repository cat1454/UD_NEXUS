import {
  verifyAuditLogIntegrity,
  type AuditLogIntegrity,
  type AuditLogRange,
  type PrismaClient,
} from "@ud-nexus/db";

import { getPrisma } from "@/lib/db";

export type AuditLogIntegrityVerifier = (
  prisma: PrismaClient,
  range: AuditLogRange,
) => Promise<AuditLogIntegrity>;

export interface AdminAuditLogDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  /** Bộ kiểm chuỗi băm của packages/db (T-028); thay được trong unit test. */
  readonly verifyIntegrity: AuditLogIntegrityVerifier;
}

export const defaultAdminAuditLogDeps: AdminAuditLogDeps = {
  prisma: getPrisma,
  now: () => new Date(),
  verifyIntegrity: (prisma, range) => verifyAuditLogIntegrity(prisma, range),
};
