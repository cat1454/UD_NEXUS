// Truy vấn quyền theo phạm vi dùng chung cho Web (Route Handler) và Realtime (Socket.IO), T-029.
// Chỉ đọc dữ liệu; quyết định cho phép hay từ chối nằm ở `decideAccess` của @ud-nexus/core. Giữ một
// truy vấn duy nhất để hai app không lệch điều kiện "còn hiệu lực" (ví dụ quên `revoked_at IS NULL`).
import type { PrismaClient } from "./client";

export interface OrganizerUnitGrantRow {
  readonly organizerUnitId: string;
  readonly role: string;
}

/** Cùng hình dạng với `AccessGrants` của @ud-nexus/core; db không phụ thuộc core nên khai báo lại. */
export interface ScopedAccessGrants {
  readonly organizerUnits: readonly OrganizerUnitGrantRow[];
  readonly judgeCompetitionIds: readonly string[];
  readonly mentorCompetitionIds: readonly string[];
}

/**
 * Quyền theo phạm vi còn hiệu lực của người dùng: thành viên BTC chưa thu hồi (QT2), không xét trạng
 * thái duyệt của đơn vị (API-78 cho thành viên đơn vị NEEDS_INFO sửa hồ sơ; endpoint cần đơn vị đã
 * duyệt tự trả UNIT_NOT_APPROVED). Giám khảo, Cố vấn theo cuộc thi để trống tới khi có bảng
 * `invitations`, `judge_assignments`, `mentor_slots` (T-023; bổ sung ở T-061, T-092): mặc định từ chối.
 */
export async function findAccessGrants(
  prisma: PrismaClient,
  userId: string,
): Promise<ScopedAccessGrants> {
  const organizerUnits = await prisma.organizerMember.findMany({
    where: { userId, revokedAt: null },
    select: { organizerUnitId: true, role: true },
  });
  return { organizerUnits, judgeCompetitionIds: [], mentorCompetitionIds: [] };
}
