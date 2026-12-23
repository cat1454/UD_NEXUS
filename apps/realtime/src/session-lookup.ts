// Tra phiên và quyền trong PostgreSQL cho Realtime; chỉ đọc đúng các cột session-auth.ts, access.ts cần.
import type { Principal } from "@ud-nexus/core";
import { findAccessGrants, type PrismaClient } from "@ud-nexus/db";

import type { FindPrincipal, PrincipalOptions } from "./access";
import {
  identityOf,
  type FindSessionByTokenHash,
  type FindSessionsByIds,
  type HandshakeSessionRecord,
} from "./session-auth";
import { createBatchedSessionLookup } from "./session-batch";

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
    findSession: createBatchedSessionLookup((hashes) => findSessionsByTokenHashes(prisma, hashes)),
    findSessionsByIds: (sessionIds) =>
      prisma.authSession.findMany({
        where: { id: { in: [...sessionIds] } },
        select: SESSION_SELECT,
      }),
    findPrincipal: (sessionId, now, options) => findPrincipal(prisma, sessionId, now, options),
  };
}

interface SessionRow {
  readonly id: string;
  readonly userId: string;
  readonly expiresAt: Date;
  readonly absoluteExpiresAt: Date;
  readonly revokedAt: Date | null;
  readonly systemRole: string;
  readonly accountStatus: string;
  readonly anonymizedAt: Date | null;
}

/**
 * Cùng các cột {@link SESSION_SELECT} nhưng một truy vấn JOIN: Prisma tách quan hệ `user` thành truy vấn
 * thứ hai, mà đây là đường nóng chạy ở mọi sự kiện của socket (T-124).
 */
async function findSessionById(
  prisma: PrismaClient,
  sessionId: string,
): Promise<HandshakeSessionRecord | null> {
  const rows = await prisma.$queryRaw<SessionRow[]>`
    SELECT s.id, s.user_id AS "userId", s.expires_at AS "expiresAt",
           s.absolute_expires_at AS "absoluteExpiresAt", s.revoked_at AS "revokedAt",
           u.system_role AS "systemRole", u.account_status AS "accountStatus",
           u.anonymized_at AS "anonymizedAt"
    FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.id = ${sessionId}::uuid`;
  const row = rows[0];
  return row === undefined ? null : toRecord(row);
}

/** Như {@link findSessionById} nhưng cho cả lô bắt tay, tra theo chỉ mục duy nhất của `token_hash`. */
async function findSessionsByTokenHashes(
  prisma: PrismaClient,
  tokenHashes: readonly string[],
): Promise<ReadonlyMap<string, HandshakeSessionRecord>> {
  const rows = await prisma.$queryRaw<(SessionRow & { tokenHash: string })[]>`
    SELECT s.token_hash AS "tokenHash", s.id, s.user_id AS "userId", s.expires_at AS "expiresAt",
           s.absolute_expires_at AS "absoluteExpiresAt", s.revoked_at AS "revokedAt",
           u.system_role AS "systemRole", u.account_status AS "accountStatus",
           u.anonymized_at AS "anonymizedAt"
    FROM auth_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ANY(${[...tokenHashes]}::bpchar[])`;
  return new Map(rows.map(({ tokenHash, ...row }) => [tokenHash, toRecord(row)]));
}

function toRecord(row: SessionRow): HandshakeSessionRecord {
  const { systemRole, accountStatus, anonymizedAt, ...session } = row;
  return { ...session, user: { systemRole, accountStatus, anonymizedAt } };
}

const NO_GRANTS = {
  organizerUnits: [],
  competitionOrganizers: [],
  judgeCompetitionIds: [],
  mentorCompetitionIds: [],
} as const;

/**
 * Vai trò hệ thống hiện tại và quyền theo phạm vi (`findAccessGrants`, cùng truy vấn với Web) của người
 * giữ phiên. Phiên đã thu hồi hoặc hết hạn, tài khoản bị khóa hoặc đã ẩn danh hóa trả `null`
 * ({@link identityOf}, cùng điều kiện lúc bắt tay): không chờ lượt kiểm lại phiên định kỳ mới chặn.
 * Không cần quyền theo phạm vi thì không tra, `grants` rỗng.
 */
async function findPrincipal(
  prisma: PrismaClient,
  sessionId: string,
  now: Date,
  { includeGrants }: PrincipalOptions,
): Promise<Principal | null> {
  const session = await findSessionById(prisma, sessionId);
  const identity = session === null ? null : identityOf(session, now);
  if (identity === null) return null;
  const grants = includeGrants ? await findAccessGrants(prisma, identity.userId) : NO_GRANTS;
  return { userId: identity.userId, systemRole: identity.systemRole, grants };
}
