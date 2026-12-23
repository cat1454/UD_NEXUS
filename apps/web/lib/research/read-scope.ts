// Phạm vi đọc hồ sơ đề tài theo 07-hop-dong-phan-quyen-nckh.md mục 1 (R08, QT13, QT15, T-159).
import { RESEARCH_VIEWER_ROLES, type ResearchViewerRole } from "@ud-nexus/core/research";
import type { Prisma } from "@ud-nexus/db";

/**
 * Cán bộ đơn vị chủ trì: còn hiệu lực trong đơn vị đã duyệt và GVHD đã từng đồng ý. Chủ nhiệm và
 * cộng sự không có tư cách cán bộ với đề tài của chính mình dù cũng thuộc đơn vị.
 */
export function unitOfficerWhere(userId: string): Prisma.ResearchProjectWhereInput {
  return {
    leadId: { not: userId },
    members: { none: { userId, status: "ACCEPTED" } },
    unit: { status: "APPROVED", members: { some: { userId, revokedAt: null } } },
    decisions: { some: { stage: "ADVISOR", approved: true } },
  };
}

/** Lời mời PENDING không cấp quyền; GVHD chỉ thấy đề tài đã từng gửi. */
export function roleWhere(
  role: ResearchViewerRole,
  userId: string,
): Prisma.ResearchProjectWhereInput {
  switch (role) {
    case "LEAD":
      return { leadId: userId };
    case "MEMBER":
      return { members: { some: { userId, status: "ACCEPTED" } } };
    case "ADVISOR":
      return {
        advisorId: userId,
        OR: [{ status: { not: "DRAFT" } }, { decisions: { some: {} } }],
      };
    case "UNIT_OFFICER":
      return unitOfficerWhere(userId);
  }
}

/** Mọi đề tài người dùng đọc được, theo bất kỳ vai trò nào. */
export const readableBy = (userId: string): Prisma.ResearchProjectWhereInput => ({
  OR: RESEARCH_VIEWER_ROLES.map((role) => roleWhere(role, userId)),
});
