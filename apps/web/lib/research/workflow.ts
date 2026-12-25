// Luồng gửi thuyết minh và xác nhận hướng dẫn (R03, R04, QT14, T-155):
// API-139 POST /api/v1/research-projects/{id}/submit
// API-140 POST /api/v1/research-projects/{id}/advisor-decision
import {
  ApiError,
  RESEARCH_ADVISING_STATUSES,
  STUDENT_SYSTEM_ROLE,
  buildResearchInvitationExpiredEvent,
  hasValidStudentIdentity,
  isAdvisorAtCapacity,
  normalizeResearchDecisionReason,
  transitionResearchProject,
  validateResearchSubmission,
  type ResearchProjectStatus,
} from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { activeAccountError, requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/locks/team";

import type { ResearchDeps } from "./deps";
import { advisorDecisionEndpoint, submitResearchProjectEndpoint } from "./endpoints";
import { notifyResearchProgress } from "./notify";
import {
  assertLeadWriteAccess,
  assertSession,
  isEligibleAdvisorAccount,
  runResearchTransaction,
  type ResearchLockedUser,
} from "./tx";
import { isAdvisorOnlyOfficer } from "./unit-officer";

const SUBMIT_TX_MESSAGES = {
  timeoutMessage: "Giao dịch gửi thuyết minh quá hạn.",
  timeoutHint: "Tải lại đề tài để kiểm tra trạng thái trước khi thử gửi lại.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử gửi lại thuyết minh.",
} as const;

const ADVISOR_TX_MESSAGES = {
  timeoutMessage: "Giao dịch ghi nhận quyết định hướng dẫn quá hạn.",
  timeoutHint: "Tải lại danh sách đề tài để kiểm tra trạng thái mới nhất.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử xác nhận lại.",
} as const;

interface LockedSubmissionProject {
  id: string;
  leadId: string;
  advisorId: string | null;
  unitId: string | null;
  title: string | null;
  summary: string | null;
  question: string | null;
  objective: string | null;
  method: string | null;
  status: string;
}

interface LockedAdvisorProject {
  id: string;
  leadId: string;
  advisorId: string | null;
  unitId: string | null;
  status: string;
}

type AdvisorAccountRow = Pick<
  ResearchLockedUser,
  "id" | "systemRole" | "accountStatus" | "anonRestrictedUntil" | "anonymizedAt"
>;

export function submitResearchProjectRoute(deps: ResearchDeps) {
  return authorizedApiRoute(submitResearchProjectEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
      throw new ApiError("NOT_FOUND");
    }
    const existing = await prisma.researchProject.findUnique({
      where: { id, leadId: session.userId },
      select: { id: true },
    });
    if (!existing) throw new ApiError("NOT_FOUND");

    return async ({ correlationId }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        SUBMIT_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeSubmit(tx, deps, session, id, correlationId, markWriteStarted),
      );
      return Response.json(result);
    };
  });
}

async function executeSubmit(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  correlationId: string,
  markWriteStarted: () => void,
) {
  // Thứ tự khóa đồng bộ với T-153: danh tính chủ nhiệm → đề tài → users theo UUID → đơn vị.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<LockedSubmissionProject[]>`
    SELECT id, lead_id AS "leadId", advisor_id AS "advisorId", unit_id AS "unitId",
           title, summary, question, objective, method, status
    FROM research_projects
    WHERE id = ${projectId}::uuid AND lead_id = ${session.userId}::uuid
    FOR UPDATE`;
  const users = await tx.$queryRaw<ResearchLockedUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode"
    FROM users
    WHERE id IN (${session.userId}::uuid, ${project?.advisorId ?? null}::uuid)
    ORDER BY id FOR SHARE`;
  const [unit] = project?.unitId
    ? await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM organizer_units WHERE id = ${project.unitId}::uuid FOR SHARE`
    : [];

  const checkedAt = await assertSession(tx, session, deps.now);
  const lead = users.find((user) => user.id === session.userId);
  assertLeadWriteAccess(lead, true, checkedAt);
  if (!project) throw new ApiError("NOT_FOUND");

  const nextStatus = transitionResearchProject({
    currentStatus: project.status as ResearchProjectStatus,
    action: "submit",
  });

  const advisor = project.advisorId
    ? users.find((user) => user.id === project.advisorId)
    : undefined;
  const fields = validateResearchSubmission(project, {
    advisorEligible: isEligibleAdvisorAccount(advisor, checkedAt),
    advisorAtCapacity:
      project.advisorId !== null && (await isAdvisorFull(tx, deps, project.advisorId)),
    unitApproved: unit?.status === "APPROVED",
  });
  if (unit?.status === "APPROVED" && (await isAdvisorOnlyOfficer(tx, project, project.advisorId))) {
    fields.push({
      location: "body",
      field: "unitId",
      message:
        "Đơn vị này chỉ có giảng viên hướng dẫn của bạn làm cán bộ nên không ai duyệt được. Chọn đơn vị khác hoặc nhờ đơn vị thêm cán bộ.",
    });
  }
  if (fields.length > 0) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Thuyết minh chưa đầy đủ hoặc giảng viên/đơn vị chủ trì không hợp lệ.",
      hint: "Hoàn thiện đầy đủ các trường báo lỗi rồi gửi lại thuyết minh.",
      details: { fields },
    });
  }

  markWriteStarted();
  const submittedAt = deps.now();
  const [updated] = await tx.researchProject.updateManyAndReturn({
    where: { id: project.id, leadId: session.userId, status: "DRAFT" },
    data: { status: nextStatus, updatedAt: submittedAt },
    select: { id: true, status: true },
  });
  if (!updated) {
    throw new ApiError("CONFLICT", {
      message: "Đề tài không còn ở trạng thái bản nháp để gửi thuyết minh.",
      hint: "Tải lại đề tài. Chỉ gửi được khi đề tài còn là bản nháp.",
    });
  }

  // Chuyển mọi lời mời PENDING sang EXPIRED và ghi sự kiện Outbox trong cùng giao dịch (QT13, NCKH-TC-05).
  const expired = await tx.researchMember.updateManyAndReturn({
    where: { projectId: project.id, status: "PENDING" },
    data: { status: "EXPIRED", updatedAt: submittedAt },
    select: { id: true, userId: true },
  });
  const submissionRound = await tx.researchDecision.count({ where: { projectId: project.id } });
  if (expired.length > 0) {
    const sorted = [...expired].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    for (const member of sorted) {
      await enqueueEvent(tx, {
        ...buildResearchInvitationExpiredEvent({
          projectId: project.id,
          invitationId: member.id,
          inviteeUserId: member.userId,
          submissionRound,
        }),
        correlationId,
      });
    }
  }

  await notifyResearchProgress(tx, {
    kind: "TO_ADVISOR",
    projectId: project.id,
    transitionKey: `${project.id}:r${submissionRound}`,
    correlationId,
  });

  return {
    status: "AWAITING_ADVISOR" as const,
    expiredInvitations: expired.length,
  };
}

export async function isAdvisorFull(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  advisorId: string,
): Promise<boolean> {
  const advisingCount = await tx.researchProject.count({
    where: { advisorId, status: { in: [...RESEARCH_ADVISING_STATUSES] } },
  });
  return isAdvisorAtCapacity(advisingCount, deps.advisorMaxProjects);
}

export function advisorDecisionRoute(deps: ResearchDeps) {
  return authorizedApiRoute(advisorDecisionEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id } = await readParams();
    if (session.user.systemRole !== "STAFF") throw new ApiError("NOT_FOUND");

    // Kiểm tra phạm vi GVHD trước khi đọc JSON body (07-hop-dong-phan-quyen-nckh.md mục 1 & 26):
    // GVHD chỉ thuộc phạm vi khi được gán VÀ đề tài đã từng gửi (status <> DRAFT hoặc đã có quyết định).
    const existing = await prisma.researchProject.findFirst({
      where: { id, advisorId: session.userId },
      select: { id: true, status: true, _count: { select: { decisions: true } } },
    });
    if (!existing || (existing.status === "DRAFT" && existing._count.decisions === 0)) {
      throw new ApiError("NOT_FOUND");
    }

    return async ({ body, correlationId }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        ADVISOR_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeAdvisorDecision(tx, deps, session, id, body, correlationId, markWriteStarted),
      );
      return Response.json(result);
    };
  });
}

async function executeAdvisorDecision(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  body: { accept: boolean; reason?: string | null },
  correlationId: string,
  markWriteStarted: () => void,
) {
  // Thứ tự khóa đồng bộ với T-153: danh tính người gọi (GVHD) → đề tài → users → đơn vị.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<LockedAdvisorProject[]>`
    SELECT id, lead_id AS "leadId", advisor_id AS "advisorId", unit_id AS "unitId", status
    FROM research_projects
    WHERE id = ${projectId}::uuid
    FOR UPDATE`;
  const [advisor] = await tx.$queryRaw<AdvisorAccountRow[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt"
    FROM users
    WHERE id = ${session.userId}::uuid
    FOR SHARE`;
  const [unit] = project?.unitId
    ? await tx.$queryRaw<{ id: string; status: string }[]>`
        SELECT id, status FROM organizer_units WHERE id = ${project.unitId}::uuid FOR SHARE`
    : [];

  const checkedAt = await assertSession(tx, session, deps.now);
  assertAdvisorWriteAccess(advisor, checkedAt);

  if (!project || project.advisorId !== session.userId) throw new ApiError("NOT_FOUND");
  if (project.status === "DRAFT") {
    const decisionCount = await tx.researchDecision.count({ where: { projectId: project.id } });
    if (decisionCount === 0) throw new ApiError("NOT_FOUND");
  }

  const reason = normalizeResearchDecisionReason(body.accept, body.reason);
  const nextStatus = transitionResearchProject({
    currentStatus: project.status as ResearchProjectStatus,
    action: body.accept ? "advisorAccept" : "advisorReject",
    reason,
  });

  // Khóa danh tính GVHD ở đầu giao dịch nên hai lần đồng ý song song không cùng vượt giới hạn.
  if (body.accept && (await isAdvisorFull(tx, deps, session.userId))) {
    throw new ApiError("CONFLICT", {
      message: `Bạn đang hướng dẫn đủ ${deps.advisorMaxProjects} đề tài nên chưa nhận thêm được.`,
      hint: "Chờ một đề tài nghiệm thu xong, hoặc trả lại để chủ nhiệm chọn giảng viên khác.",
    });
  }

  if (body.accept && unit?.status !== "APPROVED") {
    throw new ApiError("CONFLICT", {
      message: "Đơn vị chủ trì của đề tài không còn ở trạng thái phê duyệt.",
      hint: "Trả đề tài về bản nháp để chủ nhiệm chọn đơn vị chủ trì hợp lệ khác.",
    });
  }

  if (body.accept && (await isAdvisorOnlyOfficer(tx, project, session.userId))) {
    throw new ApiError("CONFLICT", {
      message: "Bạn là cán bộ duy nhất của đơn vị chủ trì nên đề tài sẽ không có người duyệt.",
      hint: "Thêm một cán bộ khác vào đơn vị rồi đồng ý, hoặc trả lại để chủ nhiệm chọn đơn vị khác.",
    });
  }

  markWriteStarted();
  const decidedAt = deps.now();
  const [updated] = await tx.researchProject.updateManyAndReturn({
    where: { id: project.id, advisorId: session.userId, status: "AWAITING_ADVISOR" },
    data: { status: nextStatus, updatedAt: decidedAt },
    select: { id: true, status: true, updatedAt: true },
  });
  if (!updated) {
    throw new ApiError("CONFLICT", {
      message: "Đề tài không còn ở trạng thái chờ giảng viên hướng dẫn xác nhận.",
      hint: "Tải lại danh sách đề tài để xem trạng thái mới nhất.",
    });
  }

  const decision = await tx.researchDecision.create({
    data: {
      projectId: project.id,
      actorId: session.userId,
      stage: "ADVISOR",
      approved: body.accept,
      reason,
      createdAt: decidedAt,
    },
    select: {
      id: true,
      stage: true,
      approved: true,
      reason: true,
      actorId: true,
      createdAt: true,
    },
  });

  const notice = { projectId: project.id, transitionKey: decision.id, correlationId };
  await notifyResearchProgress(tx, {
    ...notice,
    kind: body.accept ? "ADVISOR_ACCEPTED" : "ADVISOR_RETURNED",
  });
  if (body.accept) await notifyResearchProgress(tx, { ...notice, kind: "TO_UNIT" });

  return {
    id: updated.id,
    status: updated.status as "AWAITING_UNIT" | "DRAFT",
    decision: {
      id: decision.id,
      stage: "ADVISOR" as const,
      approved: decision.approved,
      reason: decision.reason,
      actorId: decision.actorId,
      createdAt: decision.createdAt.toISOString(),
    },
    updatedAt: updated.updatedAt.toISOString(),
  };
}

function assertAdvisorWriteAccess(advisor: AdvisorAccountRow | undefined, now: Date): void {
  if (!advisor || advisor.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");
  const error = activeAccountError(advisor, now);
  if (error) throw new ApiError(error);
  if (advisor.systemRole !== "STAFF") throw new ApiError("NOT_FOUND");
}
