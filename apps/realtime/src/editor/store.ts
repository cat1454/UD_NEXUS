// Truy vấn CSDL cho namespace /editor (T-056).
import type { PrismaClient } from "@ud-nexus/db";

export interface EditorStore {
  /**
   * Một truy vấn cho nhiều bài nộp: userId của thành viên chưa rời đội, theo bài nộp. Bài nộp không
   * còn tồn tại thì không có khóa trong kết quả.
   */
  readonly activeMemberIds: (
    submissionIds: readonly string[],
  ) => Promise<ReadonlyMap<string, ReadonlySet<string>>>;
  /** Người dùng đang là thành viên (chưa rời) của đội sở hữu bài nộp; `false` cả khi bài nộp không tồn tại. */
  readonly isTeamMember: (submissionId: string, userId: string) => Promise<boolean>;
}

export function createPrismaEditorStore(prisma: PrismaClient): EditorStore {
  return {
    activeMemberIds: async (submissionIds) => {
      const rows = await prisma.submission.findMany({
        where: { id: { in: [...submissionIds] } },
        select: {
          id: true,
          team: { select: { members: { where: { leftAt: null }, select: { userId: true } } } },
        },
      });
      return new Map(rows.map((row) => [row.id, new Set(row.team.members.map((m) => m.userId))]));
    },
    isTeamMember: async (submissionId, userId) => {
      const found = await prisma.submission.findFirst({
        where: { id: submissionId, team: { members: { some: { userId, leftAt: null } } } },
        select: { id: true },
      });
      return found !== null;
    },
  };
}
