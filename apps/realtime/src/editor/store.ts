// Truy vấn CSDL cho namespace /editor (T-056).
import type { PrismaClient } from "@ud-nexus/db";

export interface EditorStore {
  /** Người dùng đang là thành viên (chưa rời) của đội sở hữu bài nộp; `false` cả khi bài nộp không tồn tại. */
  readonly isTeamMember: (submissionId: string, userId: string) => Promise<boolean>;
}

export function createPrismaEditorStore(prisma: PrismaClient): EditorStore {
  return {
    isTeamMember: async (submissionId, userId) => {
      const found = await prisma.submission.findFirst({
        where: { id: submissionId, team: { members: { some: { userId, leftAt: null } } } },
        select: { id: true },
      });
      return found !== null;
    },
  };
}
