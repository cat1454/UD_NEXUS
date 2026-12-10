// Tra phiên trong PostgreSQL cho Realtime; chỉ đọc đúng các cột session-auth.ts cần.
import type { PrismaClient } from "@ud-nexus/db";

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
  };
}
