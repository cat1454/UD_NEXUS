// Cuộc thi một người được quản lý (B10, QT2, ADR-44, T-436).
import type { Prisma } from "@ud-nexus/db";

/** Chủ trì đơn vị thấy mọi cuộc thi của đơn vị; người khác chỉ thấy cuộc thi được giao (T-436). */
export function managedCompetitionsWhere(userId: string): Prisma.CompetitionWhereInput {
  return {
    OR: [
      { organizerUnit: { members: { some: { userId, role: "LEAD", revokedAt: null } } } },
      { organizers: { some: { userId, revokedAt: null } } },
    ],
  };
}
