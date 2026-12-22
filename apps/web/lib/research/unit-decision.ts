// Đơn vị chủ trì duyệt hoặc trả thuyết minh (R05, QT14, T-156):
// API-141 POST /api/v1/research-projects/{id}/unit-decision
import {
  ApiError,
  normalizeResearchDecisionReason,
  transitionResearchProject,
  type ResearchProjectStatus,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { activeAccountError, requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { ResearchDeps } from "./deps";
import { unitDecisionEndpoint } from "./endpoints";
import { assertSession, runResearchTransaction, type ResearchLockedUser } from "./tx";

const UNIT_TX_MESSAGES = {
  timeoutMessage: "Giao dịch ghi nhận quyết định của đơn vị chủ trì quá hạn.",
  timeoutHint: "Tải lại danh sách đề tài để kiểm tra trạng thái mới nhất.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử xét duyệt lại.",
} as const;

type OfficerAccountRow = Pick<
  ResearchLockedUser,
  "id" | "accountStatus" | "anonRestrictedUntil" | "anonymizedAt"
>;

export function unitDecisionRoute(deps: ResearchDeps) {
  return authorizedApiRoute(unitDecisionEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    // Kiểm phạm vi trước khi đọc body để người ngoài không dò được hồ sơ qua lỗi đầu vào.
    await assertUnitOfficerScope(prisma, id, session.userId);

    return async ({ body }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        UNIT_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeUnitDecision(tx, deps, session, id, body, markWriteStarted),
      );
      return Response.json(result);
    };
  });
}

/**
 * Cán bộ đơn vị chủ trì theo 07-hop-dong-phan-quyen-nckh.md mục 1: còn hiệu lực trong đơn vị đã duyệt,
 * và GVHD đã từng đồng ý. Chủ nhiệm và cộng sự không được duyệt đề tài của chính mình dù cũng thuộc đơn vị.
 */
async function assertUnitOfficerScope(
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

async function executeUnitDecision(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  body: { approve: boolean; reason?: string | null },
  markWriteStarted: () => void,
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

  const reason = normalizeResearchDecisionReason(body.approve, body.reason);
  const nextStatus = transitionResearchProject({
    currentStatus: project.status as ResearchProjectStatus,
    action: body.approve ? "unitApprove" : "unitReturn",
    reason,
  });

  markWriteStarted();
  const decidedAt = deps.now();
  const updated = await tx.researchProject.update({
    where: { id: project.id, status: "AWAITING_UNIT" },
    data: { status: nextStatus, updatedAt: decidedAt },
    select: { id: true, updatedAt: true },
  });
  const decision = await tx.researchDecision.create({
    data: {
      projectId: project.id,
      actorId: session.userId,
      stage: "UNIT",
      approved: body.approve,
      reason,
      createdAt: decidedAt,
    },
    select: { id: true, approved: true, reason: true, actorId: true, createdAt: true },
  });

  return {
    id: updated.id,
    status: nextStatus as "ACTIVE" | "DRAFT",
    decision: {
      ...decision,
      stage: "UNIT" as const,
      createdAt: decision.createdAt.toISOString(),
    },
    updatedAt: updated.updatedAt.toISOString(),
  };
}
