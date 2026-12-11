// Tra phiên và quyền trong PostgreSQL cho Realtime; chỉ đọc đúng các cột session-auth.ts, access.ts cần.
import { NO_SCOPED_GRANTS, type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { FindPrincipal } from "./access";
import type { FindSessionByTokenHash, FindSessionsByIds } from "./session-auth";

const SESSION_SELECT = {
  id: true,
  userId: true,
  expiresAt: true,
  absoluteExpiresAt: true,
  revokedAt: true,
  user: { select: { systemRole: true, accountStatus: true, anonymizedAt: true } },
} as const;

export interface SessionLookup {
  readonly findSession: FindSessionByTokenHash;
  readonly findSessionsByIds: FindSessionsByIds;
  readonly findPrincipal: FindPrincipal;
}

export function createPrismaSessionLookup(prisma: PrismaClient): SessionLookup {
  return {
    findSession: (tokenHash) =>
      prisma.authSession.findUnique({ where: { tokenHash }, select: SESSION_SELECT }),
    findSessionsByIds: (sessionIds) =>
      prisma.authSession.findMany({
        where: { id: { in: [...sessionIds] } },
        select: SESSION_SELECT,
      }),
    findPrincipal: (userId) => findPrincipal(prisma, userId),
  };
}

/**
 * Vai trò hệ thống và thành viên BTC chưa thu hồi; cùng điều kiện với `loadAccessGrants` của
 * apps/web/lib/auth/guard.ts. Giám khảo, Cố vấn để trống tới khi có `judge_assignments`, `mentor_slots`.
 * Tài khoản bị khóa hoặc đã ẩn danh hóa trả `null`: không chờ lượt kiểm lại phiên kế tiếp mới chặn.
 */
async function findPrincipal(prisma: PrismaClient, userId: string): Promise<Principal | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      systemRole: true,
      accountStatus: true,
      anonymizedAt: true,
      organizerMemberships: {
        where: { revokedAt: null },
        select: { organizerUnitId: true, role: true },
      },
    },
  });
  if (user === null || user.anonymizedAt !== null || user.accountStatus === "SUSPENDED")
    return null;
  return {
    userId,
    systemRole: user.systemRole,
    grants: { ...NO_SCOPED_GRANTS, organizerUnits: user.organizerMemberships },
  };
}
