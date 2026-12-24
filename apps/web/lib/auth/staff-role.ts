// Cấp vai trò Cán bộ, giảng viên khi vừa xác minh email trường (API-02, API-134, ADR-57).
import { shouldGrantStaffOnVerification } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma } from "@ud-nexus/db";

type Tx = Prisma.TransactionClient;

/** Đội thi hoặc đề tài chỉ sinh viên được giữ; còn thì không đổi sang vai trò khác. */
export async function hasOpenStudentWork(tx: Tx, userId: string): Promise<boolean> {
  const team = await tx.teamMember.findFirst({
    where: { userId, leftAt: null, competition: { status: { not: "ARCHIVED" } } },
    select: { id: true },
  });
  if (team !== null) return true;
  const project = await tx.researchProject.findFirst({
    where: {
      status: { not: "CLOSED" },
      OR: [{ leadId: userId }, { members: { some: { userId, status: "ACCEPTED" } } }],
    },
    select: { id: true },
  });
  return project !== null;
}

/**
 * Gọi trong giao dịch vừa đổi UNVERIFIED sang DOMAIN_VERIFIED, sau `lockUserIdentityForUpdate`.
 * Trả vai trò hiện hành của tài khoản.
 */
export async function grantStaffOnVerification(
  tx: Tx,
  input: {
    readonly userId: string;
    readonly systemRole: string;
    readonly accountType: string;
    readonly correlationId: string | null;
    readonly now: Date;
  },
): Promise<string> {
  const { userId, systemRole, accountType, now } = input;
  // Kiểm điều kiện rẻ trước để tài khoản sinh viên không tốn thêm truy vấn.
  if (!shouldGrantStaffOnVerification({ accountType, systemRole, hasStudentWork: false })) {
    return systemRole;
  }
  if (await hasOpenStudentWork(tx, userId)) return systemRole;

  await tx.user.update({ where: { id: userId }, data: { systemRole: "STAFF" } });
  await appendAuditLog(tx, {
    actorId: userId,
    actorRole: systemRole,
    action: "SYSTEM_ROLE_CHANGED",
    targetType: "USER",
    targetId: userId,
    reason: "Tự cấp sau khi xác minh email cán bộ của trường",
    correlationId: toAuditCorrelationId(input.correlationId),
    beforeData: { systemRole },
    afterData: { systemRole: "STAFF" },
    createdAt: now,
  });
  return "STAFF";
}
