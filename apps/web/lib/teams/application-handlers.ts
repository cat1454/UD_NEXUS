// API-188 đến API-192: gửi, rút và duyệt đơn vào đội (U06, T-424).
import {
  ApiError,
  buildTeamApplicationDecidedEvent,
  buildTeamApplicationSubmittedEvent,
  checkFeedText,
  pageMeta,
  teamRecruitmentClosedReason,
  toSkipTake,
  type ErrorCode,
} from "@ud-nexus/core";
import { enqueueEvent, type Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { lockTeamForUpdate, lockUserIdentityForUpdate } from "@/lib/locks/team";
import { isUniqueViolation } from "@/lib/prisma-errors";

import {
  TEAM_FOR_MEMBER_SELECT,
  addMemberToLockedTeam,
  requireJoinableStudent,
} from "./add-member";
import type {
  decideTeamApplicationEndpoint,
  listMyTeamApplicationsEndpoint,
  listTeamApplicationsEndpoint,
  submitTeamApplicationEndpoint,
  withdrawTeamApplicationEndpoint,
} from "./application-endpoints";
import type { TeamsDeps } from "./handlers";

type ApplicationDeps = Pick<TeamsDeps, "prisma" | "now">;

const APPLICATION_SELECT = {
  id: true,
  recruitmentId: true,
  teamId: true,
  message: true,
  status: true,
  createdAt: true,
  decidedAt: true,
} as const satisfies Prisma.TeamApplicationSelect;

const NEWEST_FIRST = [{ createdAt: "desc" as const }, { id: "desc" as const }];

/** Lỗi về tài khoản của người nộp; Trưởng nhóm chỉ cần biết người này chưa vào đội được. */
const APPLICANT_ERRORS: readonly ErrorCode[] = [
  "UNAUTHENTICATED",
  "ACCOUNT_SUSPENDED",
  "FORBIDDEN",
  "STUDENT_IDENTITY_REQUIRED",
];

export function createSubmitTeamApplicationHandler(
  deps: ApplicationDeps,
): ApiHandler<typeof submitTeamApplicationEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    if (body.message !== undefined) checkFeedText(body.message);
    const scope = await prisma.teamRecruitment.findUnique({
      where: { id: params.recruitmentId },
      select: { teamId: true },
    });
    if (scope === null) throw new ApiError("NOT_FOUND");

    const created = await prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, scope.teamId);
      await lockUserIdentityForUpdate(tx, userId);
      const now = deps.now();
      await requireJoinableStudent(tx, userId);
      const recruitment = await tx.teamRecruitment.findUniqueOrThrow({
        where: { id: params.recruitmentId },
        select: {
          closedReason: true,
          applyDeadline: true,
          team: { select: TEAM_FOR_MEMBER_SELECT },
        },
      });
      const { team } = recruitment;
      await requireNoTeam(tx, team.competitionId, userId);
      const closedReason = teamRecruitmentClosedReason(
        {
          closedReason: recruitment.closedReason,
          applyDeadline: recruitment.applyDeadline,
          teamStatus: team.status,
          memberCount: team.members.length,
          competition: team.competition,
        },
        now,
      );
      if (closedReason !== null) {
        throw new ApiError("CONFLICT", {
          message: "Tin tuyển này không còn nhận đơn.",
          hint: "Chọn đội khác đang tuyển trong danh sách.",
        });
      }
      await requireNoBlockingApplication(tx, params.recruitmentId, team.id, userId);

      const application = await tx.teamApplication.create({
        data: {
          recruitmentId: params.recruitmentId,
          teamId: team.id,
          applicantId: userId,
          message: body.message ?? null,
          createdAt: now,
        },
        select: APPLICATION_SELECT,
      });
      const leader = team.members.find((member) => member.role === "LEADER");
      if (leader !== undefined) {
        await enqueueEvent(tx, {
          ...buildTeamApplicationSubmittedEvent({
            teamId: team.id,
            recruitmentId: params.recruitmentId,
            applicantId: userId,
            leaderUserId: leader.userId,
          }),
          correlationId,
        });
      }
      return application;
    });
    return Response.json(serializeApplication(created), { status: 201 });
  };
}

export function createListTeamApplicationsHandler(
  deps: ApplicationDeps,
): ApiHandler<typeof listTeamApplicationsEndpoint> {
  return async ({ params, query, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const membership = await prisma.teamMember.findFirst({
      where: { teamId: params.teamId, userId, leftAt: null },
      select: { role: true },
    });
    if (membership === null) throw new ApiError("NOT_FOUND");
    if (membership.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");

    const where = { teamId: params.teamId, status: query.status };
    const [rows, total] = await prisma.$transaction([
      prisma.teamApplication.findMany({
        where,
        select: {
          ...APPLICATION_SELECT,
          applicant: {
            select: {
              id: true,
              fullName: true,
              verificationStatus: true,
              university: { select: { id: true, code: true, name: true } },
            },
          },
        },
        orderBy: NEWEST_FIRST,
        ...toSkipTake(query),
      }),
      prisma.teamApplication.count({ where }),
    ]);
    return Response.json({
      data: rows.map(({ applicant: { id, ...applicant }, ...row }) => ({
        ...serializeApplication(row),
        applicant: { userId: id, ...applicant },
      })),
      meta: pageMeta(query, total),
    });
  };
}

export function createListMyTeamApplicationsHandler(
  deps: ApplicationDeps,
): ApiHandler<typeof listMyTeamApplicationsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const where = { applicantId: userId, status: query.status };
    const [rows, total] = await prisma.$transaction([
      prisma.teamApplication.findMany({
        where,
        select: {
          ...APPLICATION_SELECT,
          team: {
            select: {
              name: true,
              competition: { select: { id: true, slug: true, title: true } },
            },
          },
        },
        orderBy: NEWEST_FIRST,
        ...toSkipTake(query),
      }),
      prisma.teamApplication.count({ where }),
    ]);
    return Response.json({
      data: rows.map(({ team, ...row }) => ({
        ...serializeApplication(row),
        teamName: team.name,
        competition: team.competition,
      })),
      meta: pageMeta(query, total),
    });
  };
}

export function createWithdrawTeamApplicationHandler(
  deps: ApplicationDeps,
): ApiHandler<typeof withdrawTeamApplicationEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const application = await prisma.teamApplication.findUnique({
      where: { id: params.applicationId, applicantId: userId },
      select: { id: true },
    });
    if (application === null) throw new ApiError("NOT_FOUND");
    return Response.json(
      serializeApplication(
        await closePendingApplication(prisma, application.id, {
          status: "WITHDRAWN",
          decidedAt: deps.now(),
        }),
      ),
    );
  };
}

export function createDecideTeamApplicationHandler(
  deps: ApplicationDeps,
): ApiHandler<typeof decideTeamApplicationEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const scope = await prisma.teamApplication.findUnique({
      where: { id: params.applicationId },
      select: {
        teamId: true,
        applicantId: true,
        recruitmentId: true,
        team: { select: { competitionId: true } },
      },
    });
    if (scope === null) throw new ApiError("NOT_FOUND");
    const accepted = body.decision === "ACCEPT";

    try {
      const decided = await prisma.$transaction(async (tx) => {
        // Cùng thứ tự khóa với gia nhập đội: cuộc thi, đội, rồi người dùng.
        await lockJudgingCompetition(tx, scope.team.competitionId);
        await lockTeamForUpdate(tx, scope.teamId);
        await lockUserIdentityForUpdate(tx, scope.applicantId);
        const now = deps.now();
        const team = await tx.team.findUniqueOrThrow({
          where: { id: scope.teamId },
          select: TEAM_FOR_MEMBER_SELECT,
        });
        const actor = team.members.find((member) => member.userId === userId);
        if (actor === undefined) throw new ApiError("NOT_FOUND");
        if (actor.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");

        // Chốt đơn trước khi thêm thành viên, để bước hủy đơn đang chờ khác không đụng tới đơn này.
        const application = await closePendingApplication(tx, params.applicationId, {
          status: accepted ? "ACCEPTED" : "REJECTED",
          decidedAt: now,
          decidedById: userId,
        });
        if (accepted) {
          if (team.status === "WITHDRAWN") {
            throw new ApiError("CONFLICT", {
              message: "Đội đã rút khỏi cuộc thi.",
              hint: "Chỉ đội đang dự thi mới nhận thêm thành viên.",
            });
          }
          // Trừ chỗ trước, rồi bước thêm thành viên mới giới hạn theo số chỗ còn lại của đội.
          await fillRecruitmentSlot(tx, scope.recruitmentId, now);
          await addApplicant(tx, team, scope.applicantId, now);
        }
        await enqueueEvent(tx, {
          ...buildTeamApplicationDecidedEvent({
            teamId: team.id,
            applicationId: params.applicationId,
            applicantId: scope.applicantId,
            accepted,
          }),
          correlationId,
        });
        return application;
      });
      return Response.json(serializeApplication(decided));
    } catch (error) {
      if (isUniqueViolation(error)) throw applicantAlreadyInTeam(error);
      throw error;
    }
  };
}

async function requireNoTeam(
  tx: Prisma.TransactionClient,
  competitionId: string,
  userId: string,
): Promise<void> {
  const membership = await tx.teamMember.findFirst({
    where: { competitionId, userId, leftAt: null },
    select: { id: true },
  });
  if (membership !== null) throw new ApiError("ALREADY_IN_TEAM");
}

async function requireNoBlockingApplication(
  tx: Prisma.TransactionClient,
  recruitmentId: string,
  teamId: string,
  applicantId: string,
): Promise<void> {
  const blocking = await tx.teamApplication.findFirst({
    where: {
      applicantId,
      OR: [
        { teamId, status: "PENDING" },
        { recruitmentId, status: "REJECTED" },
      ],
    },
    select: { status: true },
  });
  if (blocking === null) return;
  throw new ApiError(
    "CONFLICT",
    blocking.status === "PENDING"
      ? {
          message: "Bạn đang có một đơn chờ đội này trả lời.",
          hint: "Chờ kết quả hoặc rút đơn cũ trước khi gửi đơn mới.",
        }
      : {
          message: "Đội đã từ chối đơn của bạn cho tin này.",
          hint: "Chọn đội khác, hoặc chờ đội này đăng tin mới.",
        },
  );
}

/** Chỉ đổi đơn còn chờ; hai thao tác cùng lúc trên một đơn thì thao tác sau nhận 409. */
async function closePendingApplication(
  db: Prisma.TransactionClient,
  id: string,
  data: { readonly status: string; readonly decidedAt: Date; readonly decidedById?: string },
) {
  const { count } = await db.teamApplication.updateMany({ where: { id, status: "PENDING" }, data });
  if (count === 0) {
    throw new ApiError("CONFLICT", {
      message: "Đơn này không còn chờ trả lời.",
      hint: "Tải lại danh sách đơn để xem trạng thái mới.",
    });
  }
  return db.teamApplication.findUniqueOrThrow({ where: { id }, select: APPLICATION_SELECT });
}

async function addApplicant(
  tx: Prisma.TransactionClient,
  team: Parameters<typeof addMemberToLockedTeam>[1],
  applicantId: string,
  now: Date,
): Promise<void> {
  try {
    await addMemberToLockedTeam(tx, team, applicantId, now);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.errorCode === "ALREADY_IN_TEAM") throw applicantAlreadyInTeam(error);
    if (error.errorCode === "TEAM_FULL") {
      throw new ApiError("TEAM_FULL", {
        hint: "Từ chối đơn này, hoặc giữ đơn lại để nhận khi đội có chỗ trống.",
        cause: error,
      });
    }
    if (APPLICANT_ERRORS.includes(error.errorCode)) {
      throw new ApiError("CONFLICT", {
        message: "Sinh viên này hiện chưa đủ điều kiện vào đội.",
        hint: "Chọn đơn khác, hoặc chờ sinh viên cập nhật hồ sơ rồi thử lại.",
        cause: error,
      });
    }
    throw error;
  }
}

/** Nhận một người qua tin thì số người cần giảm một; đủ người thì đóng tin. */
async function fillRecruitmentSlot(
  tx: Prisma.TransactionClient,
  recruitmentId: string,
  now: Date,
): Promise<void> {
  const open = { id: recruitmentId, status: "OPEN" };
  const { count } = await tx.teamRecruitment.updateMany({
    where: { ...open, slots: { gt: 1 } },
    data: { slots: { decrement: 1 } },
  });
  if (count > 0) return;
  await tx.teamRecruitment.updateMany({
    where: open,
    data: { status: "CLOSED", closedReason: "SLOTS_FILLED", closedAt: now },
  });
}

function applicantAlreadyInTeam(cause: unknown): ApiError {
  return new ApiError("ALREADY_IN_TEAM", {
    message: "Sinh viên này đã có đội trong cuộc thi.",
    hint: "Chọn đơn khác.",
    cause,
  });
}

function serializeApplication(
  row: Prisma.TeamApplicationGetPayload<{ select: typeof APPLICATION_SELECT }>,
) {
  return {
    applicationId: row.id,
    recruitmentId: row.recruitmentId,
    teamId: row.teamId,
    message: row.message,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}
