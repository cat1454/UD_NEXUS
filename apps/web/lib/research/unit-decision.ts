// Đơn vị chủ trì duyệt hoặc trả thuyết minh (R05, QT14, T-156):
// API-141 POST /api/v1/research-projects/{id}/unit-decision
import {
  normalizeResearchDecisionReason,
  transitionResearchProject,
  type ResearchProjectStatus,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";

import type { ResearchDeps } from "./deps";
import { unitDecisionEndpoint } from "./endpoints";
import { notifyResearchProgress } from "./notify";
import { runResearchTransaction } from "./tx";
import { assertUnitOfficerScope, lockUnitOfficerProject } from "./unit-officer";

const UNIT_TX_MESSAGES = {
  timeoutMessage: "Giao dịch ghi nhận quyết định của đơn vị chủ trì quá hạn.",
  timeoutHint: "Tải lại danh sách đề tài để kiểm tra trạng thái mới nhất.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử xét duyệt lại.",
} as const;

export function unitDecisionRoute(deps: ResearchDeps) {
  return authorizedApiRoute(unitDecisionEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    // Kiểm phạm vi trước khi đọc body để người ngoài không dò được hồ sơ qua lỗi đầu vào.
    await assertUnitOfficerScope(prisma, id, session.userId);

    return async ({ body, correlationId }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        UNIT_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeUnitDecision(tx, deps, session, id, body, correlationId, markWriteStarted),
      );
      return Response.json(result);
    };
  });
}

async function executeUnitDecision(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  body: { approve: boolean; reason?: string | null },
  correlationId: string,
  markWriteStarted: () => void,
) {
  const project = await lockUnitOfficerProject(tx, deps, session, projectId);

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

  await notifyResearchProgress(tx, {
    kind: body.approve ? "UNIT_APPROVED" : "UNIT_RETURNED",
    projectId: project.id,
    transitionKey: decision.id,
    correlationId,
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
