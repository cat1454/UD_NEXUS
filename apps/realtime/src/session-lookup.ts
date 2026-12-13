// Tra phiên và quyền trong PostgreSQL cho Realtime; chỉ đọc đúng các cột session-auth.ts, access.ts cần.
import type { Principal } from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

import type { FindPrincipal } from "./access";
import { identityOf, type FindSessionByTokenHash, type FindSessionsByIds } from "./session-auth";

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
    findPrincipal: (sessionId, now) => findPrincipal(prisma, sessionId, now),
  };
}

/**
 * Vai trò hệ thống hiện tại và quyền theo phạm vi (`findAccessGrants`, cùng truy vấn với Web) của người
 * giữ phiên. Phiên đã thu hồi hoặc hết hạn, tài khoản bị khóa hoặc đã ẩn danh hóa trả `null`
 * ({@link identityOf}, cùng điều kiện lúc bắt tay): không chờ lượt kiểm lại phiên định kỳ mới chặn.
 */
async function findPrincipal(
  prisma: PrismaClient,
  sessionId: string,
  now: Date,
): Promise<Principal | null> {
  const session = await prisma.authSession.findUnique({
    where: { id: sessionId },
    select: SESSION_SELECT,
  });
  const identity = session === null ? null : identityOf(session, now);
  if (identity === null) return null;
  const grants = await findAccessGrants(prisma, identity.userId);
  return { userId: identity.userId, systemRole: identity.systemRole, grants };
}
