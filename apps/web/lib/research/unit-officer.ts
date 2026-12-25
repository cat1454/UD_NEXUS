// Phạm vi và khóa của cán bộ đơn vị chủ trì, dùng chung cho API-141 và API-143 (T-156, T-158).
import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { activeAccountError } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { ResearchDeps } from "./deps";
import { unitOfficerWhere } from "./read-scope";
import { assertSession, type ResearchLockedUser } from "./tx";

type OfficerAccountRow = Pick<
  ResearchLockedUser,
  "id" | "accountStatus" | "anonRestrictedUntil" | "anonymizedAt"
>;

/** Người gọi phải là cán bộ đơn vị chủ trì của đề tài; ngoài phạm vi thì trả 404. */
export async function assertUnitOfficerScope(
  client: Pick<Prisma.TransactionClient, "researchProject">,
  projectId: string,
  userId: string,
): Promise<void> {
  const project = await client.researchProject.findFirst({
    where: {
      id: projectId,
      ...unitOfficerWhere(userId),
    },
    select: { id: true },
  });
  if (!project) throw new ApiError("NOT_FOUND");
}

/**
 * GVHD là cán bộ duy nhất xử lý được hồ sơ của đơn vị: họ không được tự duyệt (QT14) nên đề tài sẽ
 * kẹt. Đơn vị chưa có cán bộ nào là chuyện khác, không chặn ở đây.
 */
export async function isAdvisorOnlyOfficer(
  tx: Prisma.TransactionClient,
  project: { readonly id: string; readonly leadId: string; readonly unitId: string | null },
  advisorId: string | null,
): Promise<boolean> {
  if (project.unitId === null || advisorId === null) return false;
  const [officers, members] = await Promise.all([
    tx.organizerMember.findMany({
      where: { organizerUnitId: project.unitId, revokedAt: null },
      select: { userId: true },
    }),
    tx.researchMember.findMany({
      where: { projectId: project.id, status: "ACCEPTED" },
      select: { userId: true },
    }),
  ]);
  const team = new Set([project.leadId, ...members.map(({ userId }) => userId)]);
  const reviewers = officers.filter(({ userId }) => !team.has(userId));
  return reviewers.length > 0 && reviewers.every(({ userId }) => userId === advisorId);
}

/** Khóa đề tài và tư cách cán bộ, rồi kiểm lại phiên, tài khoản và phạm vi dưới khóa. */
export async function lockUnitOfficerProject(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
) {
  // Thứ tự khóa đồng bộ với API-140: danh tính người gọi → đề tài → users → đơn vị → tư cách cán bộ.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<{ id: string; unitId: string | null; status: string }[]>`
    SELECT id, unit_id AS "unitId", status
    FROM research_projects
    WHERE id = ${projectId}::uuid
    FOR UPDATE`;
  const [officer] = await tx.$queryRaw<OfficerAccountRow[]>`
    SELECT id, account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt"
    FROM users
    WHERE id = ${session.userId}::uuid
    FOR SHARE`;
  if (project?.unitId) {
    await tx.$queryRaw`
      SELECT id FROM organizer_units WHERE id = ${project.unitId}::uuid FOR SHARE`;
    await tx.$queryRaw`
      SELECT user_id FROM organizer_members
      WHERE organizer_unit_id = ${project.unitId}::uuid AND user_id = ${session.userId}::uuid
      FOR SHARE`;
  }

  const checkedAt = await assertSession(tx, session, deps.now);
  if (!officer || officer.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");
  const accountError = activeAccountError(officer, checkedAt);
  if (accountError) throw new ApiError(accountError);
  if (!project) throw new ApiError("NOT_FOUND");
  // Đọc lại dưới khóa: cán bộ có thể vừa bị thu hồi trong lúc chờ.
  await assertUnitOfficerScope(tx, project.id, session.userId);
  return project;
}
