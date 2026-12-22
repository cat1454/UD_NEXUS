// Phạm vi và khóa của cán bộ đơn vị chủ trì, dùng chung cho API-141 và API-143 (T-156, T-158).
import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { activeAccountError } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { ResearchDeps } from "./deps";
import { assertSession, type ResearchLockedUser } from "./tx";

type OfficerAccountRow = Pick<
  ResearchLockedUser,
  "id" | "accountStatus" | "anonRestrictedUntil" | "anonymizedAt"
>;

/**
 * Cán bộ đơn vị chủ trì theo 07-hop-dong-phan-quyen-nckh.md mục 1: còn hiệu lực trong đơn vị đã duyệt,
 * và GVHD đã từng đồng ý. Chủ nhiệm và cộng sự không được duyệt đề tài của chính mình dù cũng thuộc đơn vị.
 */
export async function assertUnitOfficerScope(
  client: Pick<Prisma.TransactionClient, "researchProject">,
  projectId: string,
  userId: string,
): Promise<void> {
  const project = await client.researchProject.findFirst({
    where: {
      id: projectId,
      leadId: { not: userId },
      members: { none: { userId, status: "ACCEPTED" } },
      unit: { status: "APPROVED", members: { some: { userId, revokedAt: null } } },
      decisions: { some: { stage: "ADVISOR", approved: true } },
    },
    select: { id: true },
  });
  if (!project) throw new ApiError("NOT_FOUND");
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
