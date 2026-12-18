// Luồng tuyển cộng sự đề tài NCKH (R02, QT13, T-154):
// API-148 GET /api/v1/research-projects/{id}/candidates
// API-137 POST /api/v1/research-projects/{id}/invitations
// API-149 GET /api/v1/me/research-invitations
// API-138 PATCH /api/v1/research-projects/{id}/invitations/{inviteId}
import {
  ApiError,
  STUDENT_SYSTEM_ROLE,
  hasValidStudentIdentity,
  pageMeta,
  toSkipTake,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { activeAccountError, requireSession } from "@/lib/auth/guard";
import type { ActiveSession } from "@/lib/auth/session";
import { lockUserIdentityForUpdate } from "@/lib/teams/lock";

import { DEFAULT_RESEARCH_REINVITE_COOLDOWN_MS, type ResearchDeps } from "./deps";
import {
  inviteResearchCollaboratorEndpoint,
  listMyResearchInvitationsEndpoint,
  listResearchCandidatesEndpoint,
  respondResearchInvitationEndpoint,
} from "./invitations-endpoints";
import {
  assertLeadWriteAccess,
  assertSession,
  runResearchTransaction,
  type ResearchLockedUser,
} from "./tx";

const INVITE_TX_MESSAGES = {
  timeoutMessage: "Giao dịch gửi lời mời cộng sự quá hạn.",
  timeoutHint: "Tải lại danh sách thành viên trước khi thử mời lại.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử gửi lời mời lại.",
} as const;

const RESPOND_TX_MESSAGES = {
  timeoutMessage: "Giao dịch phản hồi lời mời cộng sự quá hạn.",
  timeoutHint: "Tải lại danh sách lời mời của bạn để kiểm tra trạng thái mới nhất.",
  busyMessage: "Đề tài đang được xử lý bởi giao dịch khác.",
  busyHint: "Chờ vài giây rồi thử trả lời lời mời lại.",
} as const;

interface LockedCandidateUser extends ResearchLockedUser {
  isReadyForTeam: boolean;
}

interface LockedInvitationRow {
  id: string;
  status: string;
  updatedAt: Date;
}

function getReinviteCooldownMs(deps: ResearchDeps): number {
  return deps.reinviteCooldownMs ?? DEFAULT_RESEARCH_REINVITE_COOLDOWN_MS;
}

function isEligibleCandidateAccount(user: LockedCandidateUser | undefined, now: Date): boolean {
  return (
    user !== undefined &&
    user.systemRole === STUDENT_SYSTEM_ROLE &&
    user.anonymizedAt === null &&
    user.isReadyForTeam &&
    activeAccountError(user, now) === null &&
    hasValidStudentIdentity(user)
  );
}

export function listResearchCandidatesRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listResearchCandidatesEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await requireSession(prisma, request, now, { requireActive: true });
    const { id } = await readParams();
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
      throw new ApiError("NOT_FOUND");
    }
    const project = await prisma.researchProject.findUnique({
      where: { id, leadId: session.userId },
      select: { id: true, status: true },
    });
    if (!project) throw new ApiError("NOT_FOUND");

    return async ({ query }) => {
      if (project.status !== "DRAFT") {
        throw new ApiError("CONFLICT", {
          message: "Chỉ tìm được ứng viên khi đề tài ở trạng thái bản nháp.",
          hint: "Đề tài hiện không ở trạng thái DRAFT nên không thể tuyển thêm cộng sự.",
        });
      }

      const q = query.q && query.q.length > 0 ? query.q : undefined;
      const cooldownCutoff = new Date(now.getTime() - getReinviteCooldownMs(deps));
      const { skip, take } = toSkipTake(query);
      const searchPattern = q === undefined ? null : `%${q.replace(/[\\%_]/g, "\\$&")}%`;
      const [rows, total] = await Promise.all([
        prisma.$queryRaw<{ id: string; fullName: string; universityId: string }[]>`
          SELECT u.id, u.full_name AS "fullName", u.university_id AS "universityId"
          FROM users u
          WHERE u.id <> ${session.userId}::uuid
            AND u.system_role = 'STUDENT'
            AND u.anonymized_at IS NULL
            AND u.is_ready_for_team = true
            AND u.university_id IS NOT NULL
            AND u.student_code ~ E'[^[:space:]]'
            AND (u.account_status = 'ACTIVE' OR
                 (u.account_status = 'ANON_RESTRICTED' AND u.anon_restricted_until <= ${now}))
            AND (u.verification_status IN ('DOMAIN_VERIFIED', 'MANUALLY_VERIFIED') OR
                 u.student_code IS NOT NULL)
            AND (${searchPattern}::text IS NULL OR u.full_name ILIKE ${searchPattern} ESCAPE E'\\\\')
            AND NOT EXISTS (
              SELECT 1 FROM research_members rm
              WHERE rm.project_id = ${project.id}::uuid AND rm.user_id = u.id
                AND (rm.status IN ('PENDING', 'ACCEPTED') OR
                     (rm.status IN ('DECLINED', 'EXPIRED') AND rm.updated_at > ${cooldownCutoff}))
            )
          ORDER BY u.full_name ASC, u.id ASC
          OFFSET ${skip} LIMIT ${take}`,
        prisma.$queryRaw<{ total: bigint }[]>`
          SELECT COUNT(*)::bigint AS total
          FROM users u
          WHERE u.id <> ${session.userId}::uuid
            AND u.system_role = 'STUDENT'
            AND u.anonymized_at IS NULL
            AND u.is_ready_for_team = true
            AND u.university_id IS NOT NULL
            AND u.student_code ~ E'[^[:space:]]'
            AND (u.account_status = 'ACTIVE' OR
                 (u.account_status = 'ANON_RESTRICTED' AND u.anon_restricted_until <= ${now}))
            AND (u.verification_status IN ('DOMAIN_VERIFIED', 'MANUALLY_VERIFIED') OR
                 u.student_code IS NOT NULL)
            AND (${searchPattern}::text IS NULL OR u.full_name ILIKE ${searchPattern} ESCAPE E'\\\\')
            AND NOT EXISTS (
              SELECT 1 FROM research_members rm
              WHERE rm.project_id = ${project.id}::uuid AND rm.user_id = u.id
                AND (rm.status IN ('PENDING', 'ACCEPTED') OR
                     (rm.status IN ('DECLINED', 'EXPIRED') AND rm.updated_at > ${cooldownCutoff}))
            )`,
      ]);

      return Response.json({
        data: rows.map((row) => ({
          userId: row.id,
          displayName: row.fullName,
          universityId: row.universityId,
        })),
        meta: pageMeta(query, Number(total[0]?.total ?? 0)),
      });
    };
  });
}

export function inviteResearchCollaboratorRoute(deps: ResearchDeps) {
  return authorizedApiRoute(inviteResearchCollaboratorEndpoint, async (request, readParams) => {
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

    return async ({ body }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        INVITE_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeInviteCollaborator(tx, deps, session, id, body.userId, markWriteStarted),
      );
      return Response.json(result, { status: 201 });
    };
  });
}

async function executeInviteCollaborator(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  targetUserId: string,
  markWriteStarted: () => void,
) {
  const inviteeId = targetUserId.toLowerCase();

  // Thứ tự khóa đồng bộ với T-153 & T-155:
  // danh tính chủ nhiệm → đề tài (FOR NO KEY UPDATE) → users theo UUID (FOR SHARE) → research_members.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT id, status
    FROM research_projects
    WHERE id = ${projectId}::uuid AND lead_id = ${session.userId}::uuid
    FOR NO KEY UPDATE`;
  const users = await tx.$queryRaw<LockedCandidateUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode", is_ready_for_team AS "isReadyForTeam"
    FROM users
    WHERE id IN (${session.userId}::uuid, ${inviteeId}::uuid)
    ORDER BY id FOR SHARE`;

  const checkedAt = await assertSession(tx, session, deps.now);
  const lead = users.find((user) => user.id === session.userId);
  assertLeadWriteAccess(lead, true, checkedAt);
  if (!project) throw new ApiError("NOT_FOUND");

  if (project.status !== "DRAFT") {
    throw new ApiError("CONFLICT", {
      message: "Chỉ gửi lời mời cộng sự khi đề tài ở trạng thái bản nháp.",
      hint: "Tải lại đề tài. Đề tài đã gửi không thể mời thêm cộng sự.",
    });
  }

  if (inviteeId === session.userId.toLowerCase()) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Không thể tự mời chính mình làm cộng sự.",
      hint: "Chọn một sinh viên khác từ danh sách ứng viên.",
      details: {
        fields: [
          {
            location: "body",
            field: "userId",
            message: "Không thể tự mời chủ nhiệm đề tài.",
          },
        ],
      },
    });
  }

  const invitee = users.find((user) => user.id === inviteeId);
  const [existingInvite] = await tx.$queryRaw<LockedInvitationRow[]>`
    SELECT id, status, updated_at AS "updatedAt"
    FROM research_members
    WHERE project_id = ${project.id}::uuid AND user_id = ${inviteeId}::uuid
    FOR UPDATE`;

  if (existingInvite?.status === "PENDING" || existingInvite?.status === "ACCEPTED") {
    throw new ApiError("CONFLICT", {
      message:
        existingInvite.status === "ACCEPTED"
          ? "Sinh viên này đã là cộng sự của đề tài."
          : "Sinh viên này đang có lời mời chờ phản hồi.",
      hint: "Tải lại danh sách thành viên của đề tài.",
    });
  }
  if (
    existingInvite &&
    (existingInvite.status === "DECLINED" || existingInvite.status === "EXPIRED")
  ) {
    const availableAt = new Date(existingInvite.updatedAt.getTime() + getReinviteCooldownMs(deps));
    if (checkedAt < availableAt) {
      throw new ApiError("CONFLICT", {
        message: "Chưa hết thời gian chờ để mời lại sinh viên này.",
        hint: "Vui lòng chờ đến thời điểm availableAt rồi thử mời lại.",
        details: { availableAt: availableAt.toISOString() },
      });
    }
  }

  if (!isEligibleCandidateAccount(invitee, checkedAt)) {
    throw new ApiError("VALIDATION_ERROR", {
      message: "Sinh viên được chọn không đủ điều kiện nhận lời mời cộng sự.",
      hint: "Chọn sinh viên đang hoạt động, đã có định danh trường và bật sẵn sàng ghép đội.",
      details: {
        fields: [
          {
            location: "body",
            field: "userId",
            message: "Sinh viên không đủ điều kiện nhận lời mời.",
          },
        ],
      },
    });
  }

  if (existingInvite) {
    markWriteStarted();
    const invitedAt = deps.now();
    const updated = await tx.researchMember.update({
      where: { id: existingInvite.id },
      data: { status: "PENDING", updatedAt: invitedAt },
      select: { id: true, status: true },
    });
    return { inviteId: updated.id, status: "PENDING" as const };
  }

  markWriteStarted();
  const invitedAt = deps.now();
  try {
    const created = await tx.researchMember.create({
      data: {
        projectId: project.id,
        userId: invitee!.id,
        status: "PENDING",
        createdAt: invitedAt,
        updatedAt: invitedAt,
      },
      select: { id: true, status: true },
    });
    return { inviteId: created.id, status: "PENDING" as const };
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") {
      throw new ApiError("CONFLICT", {
        message: "Sinh viên này đã có lời mời trong đề tài.",
        hint: "Tải lại danh sách thành viên của đề tài.",
      });
    }
    throw error;
  }
}

export function listMyResearchInvitationsRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listMyResearchInvitationsEndpoint, async (request) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });

    return async ({ query }) => {
      const where: Prisma.ResearchMemberWhereInput = {
        userId: session.userId,
        status: "PENDING",
        project: { status: "DRAFT" },
      };
      const { skip, take } = toSkipTake(query);
      const [rows, total] = await Promise.all([
        prisma.researchMember.findMany({
          where,
          orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
          skip,
          take,
          select: {
            id: true,
            projectId: true,
            project: {
              select: {
                title: true,
                lead: { select: { fullName: true } },
              },
            },
          },
        }),
        prisma.researchMember.count({ where }),
      ]);

      return Response.json({
        data: rows.map((row) => ({
          inviteId: row.id,
          projectId: row.projectId,
          projectTitle: row.project.title,
          inviterName: row.project.lead.fullName,
        })),
        meta: pageMeta(query, total),
      });
    };
  });
}

export function respondResearchInvitationRoute(deps: ResearchDeps) {
  return authorizedApiRoute(respondResearchInvitationEndpoint, async (request, readParams) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    const { id, inviteId } = await readParams();
    if (session.user.systemRole !== STUDENT_SYSTEM_ROLE || !hasValidStudentIdentity(session.user)) {
      throw new ApiError("NOT_FOUND");
    }

    // Kiểm tra phạm vi lời mời của chính người gọi trước khi đọc JSON body (chống IDOR).
    const existing = await prisma.researchMember.findFirst({
      where: { id: inviteId, projectId: id, userId: session.userId },
      select: { id: true },
    });
    if (!existing) throw new ApiError("NOT_FOUND");

    return async ({ body }) => {
      const result = await runResearchTransaction(
        prisma,
        deps,
        session,
        RESPOND_TX_MESSAGES,
        (tx, markWriteStarted) =>
          executeRespondInvitation(tx, deps, session, id, inviteId, body.accept, markWriteStarted),
      );
      return Response.json(result);
    };
  });
}

async function executeRespondInvitation(
  tx: Prisma.TransactionClient,
  deps: ResearchDeps,
  session: ActiveSession,
  projectId: string,
  inviteId: string,
  accept: boolean,
  markWriteStarted: () => void,
) {
  // Thứ tự khóa đồng bộ với T-155 (API-139):
  // danh tính người trả lời → đề tài (FOR SHARE) → tài khoản người trả lời (FOR SHARE) → cập nhật lời mời.
  await lockUserIdentityForUpdate(tx, session.userId);
  const [project] = await tx.$queryRaw<{ id: string; status: string }[]>`
    SELECT id, status
    FROM research_projects
    WHERE id = ${projectId}::uuid
    FOR SHARE`;
  const [responder] = await tx.$queryRaw<ResearchLockedUser[]>`
    SELECT id, system_role AS "systemRole", account_status AS "accountStatus",
           anon_restricted_until AS "anonRestrictedUntil", anonymized_at AS "anonymizedAt",
           university_id AS "universityId", verification_status AS "verificationStatus",
           student_code AS "studentCode"
    FROM users
    WHERE id = ${session.userId}::uuid
    FOR SHARE`;

  const checkedAt = await assertSession(tx, session, deps.now);
  if (!responder || responder.anonymizedAt !== null) throw new ApiError("UNAUTHENTICATED");
  const accountError = activeAccountError(responder, checkedAt);
  if (accountError) throw new ApiError(accountError);
  if (!project) throw new ApiError("NOT_FOUND");

  const member = await tx.researchMember.findFirst({
    where: { id: inviteId, projectId: project.id, userId: session.userId },
    select: { id: true, status: true },
  });
  if (!member) throw new ApiError("NOT_FOUND");

  if (project.status !== "DRAFT") {
    throw new ApiError("CONFLICT", {
      message: "Đề tài không còn ở trạng thái bản nháp nên không thể phản hồi lời mời.",
      hint: "Tải lại danh sách lời mời của bạn.",
    });
  }
  if (member.status !== "PENDING") {
    throw new ApiError("CONFLICT", {
      message: "Lời mời này đã được xử lý hoặc đã hết hiệu lực.",
      hint: "Tải lại danh sách lời mời của bạn.",
    });
  }

  markWriteStarted();
  const nextStatus = accept ? ("ACCEPTED" as const) : ("DECLINED" as const);
  const respondedAt = deps.now();
  const updated = await tx.researchMember.updateMany({
    where: {
      id: inviteId,
      projectId: project.id,
      userId: session.userId,
      status: "PENDING",
      project: { status: "DRAFT" },
    },
    data: { status: nextStatus, updatedAt: respondedAt },
  });
  if (updated.count !== 1) {
    throw new ApiError("CONFLICT", {
      message: "Lời mời này đã được xử lý hoặc đã hết hiệu lực.",
      hint: "Tải lại danh sách lời mời của bạn.",
    });
  }

  return { status: nextStatus };
}
