// API-183 đến API-187: tin tuyển thành viên của đội (U05, T-423).
import {
  ApiError,
  checkCompetitionAllowsTeamCreation,
  checkFeedText,
  checkTeamRecruitmentInput,
  pageMeta,
  teamRecruitmentClosedReason,
  toSkipTake,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockTeamForUpdate } from "@/lib/locks/team";

import type { TeamsDeps } from "./handlers";
import type {
  closeTeamRecruitmentEndpoint,
  createTeamRecruitmentEndpoint,
  getTeamRecruitmentEndpoint,
  listTeamRecruitmentsEndpoint,
  updateTeamRecruitmentEndpoint,
} from "./recruitment-endpoints";

type RecruitmentDeps = Pick<TeamsDeps, "prisma" | "now">;

const RECRUITMENT_SELECT = {
  id: true,
  teamId: true,
  description: true,
  neededAxis: true,
  slots: true,
  applyDeadline: true,
  closedReason: true,
  createdAt: true,
} as const satisfies Prisma.TeamRecruitmentSelect;

const TEAM_SELECT = {
  id: true,
  status: true,
  members: { where: { leftAt: null }, select: { userId: true, role: true } },
  competition: {
    select: {
      status: true,
      maxTeamSize: true,
      registrationDeadline: true,
      rounds: {
        select: { seq: true, status: true, opensAt: true, submissionDeadline: true },
        orderBy: { seq: "asc" as const },
      },
    },
  },
  recruitments: {
    select: RECRUITMENT_SELECT,
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
    take: 1,
  },
} as const satisfies Prisma.TeamSelect;

type RecruitmentRow = Prisma.TeamRecruitmentGetPayload<{ select: typeof RECRUITMENT_SELECT }>;
type TeamRow = Prisma.TeamGetPayload<{ select: typeof TEAM_SELECT }>;

export function createListTeamRecruitmentsHandler(
  deps: RecruitmentDeps,
): ApiHandler<typeof listTeamRecruitmentsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    await requireSession(prisma, request, now);

    const { competitionId, neededAxis, universityId, minSlots } = query;
    // Đội đầy đã đóng tin trong giao dịch thêm thành viên; các mốc thời gian phải xét lại khi đọc.
    const where: Prisma.TeamRecruitmentWhereInput = {
      status: "OPEN",
      applyDeadline: { gt: now },
      neededAxis,
      slots: minSlots === undefined ? undefined : { gte: minSlots },
      team: {
        competitionId,
        status: { not: "WITHDRAWN" },
        competition: { status: "PUBLISHED", registrationDeadline: { gte: now } },
        members: universityId === undefined ? undefined : { some: { leftAt: null, universityId } },
      },
    };
    const [rows, total] = await prisma.$transaction([
      prisma.teamRecruitment.findMany({
        where,
        select: {
          ...RECRUITMENT_SELECT,
          team: {
            select: {
              name: true,
              competition: { select: { id: true, slug: true, title: true, maxTeamSize: true } },
              members: {
                where: { leftAt: null },
                select: { university: { select: { id: true, code: true, name: true } } },
                orderBy: [{ joinedAt: "asc" }, { id: "asc" }],
              },
            },
          },
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...toSkipTake(query),
      }),
      prisma.teamRecruitment.count({ where }),
    ]);

    return Response.json({
      data: rows.map((row) => {
        const { maxTeamSize, ...competition } = row.team.competition;
        const universities = new Map(
          row.team.members.map(({ university }) => [university.id, university]),
        );
        return {
          ...serializeContent(row),
          teamName: row.team.name,
          memberCount: row.team.members.length,
          maxTeamSize,
          universities: [...universities.values()],
          competition,
        };
      }),
      meta: pageMeta(query, total),
    });
  };
}

export function createGetTeamRecruitmentHandler(
  deps: RecruitmentDeps,
): ApiHandler<typeof getTeamRecruitmentEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireSession(prisma, request, now);
    const team = await prisma.team.findUnique({
      where: { id: params.teamId },
      select: TEAM_SELECT,
    });
    if (team === null || !team.members.some((member) => member.userId === userId)) {
      throw new ApiError("NOT_FOUND");
    }
    const latest = team.recruitments[0];
    return Response.json({
      recruitment: latest === undefined ? null : serializeRecruitment(latest, team, now),
    });
  };
}

export function createCreateTeamRecruitmentHandler(
  deps: RecruitmentDeps,
): ApiHandler<typeof createTeamRecruitmentEndpoint> {
  return async ({ params, body, request }) => {
    const result = await withLeaderTeam(deps, request, params.teamId, async (tx, scope) => {
      const { team, userId, now } = scope;
      checkFeedText(body.description);
      if (team.status === "WITHDRAWN") throw withdrawnConflict();
      const { competition } = team;
      if (!checkCompetitionAllowsTeamCreation(competition, competition.rounds, now).allowed) {
        throw new ApiError("ROUND_NOT_OPEN", {
          message: "Cuộc thi hiện không nhận thêm thành viên cho đội.",
        });
      }
      const openSeats = competition.maxTeamSize - team.members.length;
      if (openSeats <= 0) throw new ApiError("TEAM_FULL");

      const applyDeadline = new Date(body.applyDeadline);
      requireValidInput({ slots: body.slots, applyDeadline }, team, now);

      const latest = team.recruitments[0];
      if (latest !== undefined && latest.closedReason === null) {
        const closedReason = closedReasonOf(latest, team, now);
        if (closedReason === null) {
          throw new ApiError("CONFLICT", {
            message: "Đội đang có một tin tuyển còn mở.",
            hint: "Sửa tin đang mở hoặc đóng tin đó trước khi đăng tin mới.",
          });
        }
        // Tin hết hạn mà chưa có thao tác nào ghi lại: chốt trước để nhường chỗ cho tin mới.
        await tx.teamRecruitment.update({
          where: { id: latest.id },
          data: { status: "CLOSED", closedReason, closedAt: now },
        });
      }
      const created = await tx.teamRecruitment.create({
        data: { ...body, applyDeadline, teamId: team.id, createdById: userId, createdAt: now },
        select: RECRUITMENT_SELECT,
      });
      return serializeRecruitment(created, team, now);
    });
    return Response.json(result, { status: 201 });
  };
}

export function createUpdateTeamRecruitmentHandler(
  deps: RecruitmentDeps,
): ApiHandler<typeof updateTeamRecruitmentEndpoint> {
  return async ({ params, body, request }) => {
    const result = await withLeaderTeam(deps, request, params.teamId, async (tx, scope) => {
      const { team, now } = scope;
      if (body.description !== undefined) checkFeedText(body.description);
      const current = requireOpenRecruitment(team, now);
      const applyDeadline =
        body.applyDeadline === undefined ? current.applyDeadline : new Date(body.applyDeadline);
      requireValidInput({ slots: body.slots ?? current.slots, applyDeadline }, team, now);
      const updated = await tx.teamRecruitment.update({
        where: { id: current.id },
        data: { ...body, applyDeadline },
        select: RECRUITMENT_SELECT,
      });
      return serializeRecruitment(updated, team, now);
    });
    return Response.json(result);
  };
}

export function createCloseTeamRecruitmentHandler(
  deps: RecruitmentDeps,
): ApiHandler<typeof closeTeamRecruitmentEndpoint> {
  return async ({ params, request }) => {
    const result = await withLeaderTeam(deps, request, params.teamId, async (tx, scope) => {
      const { team, now } = scope;
      const current = requireOpenRecruitment(team, now);
      const closed = await tx.teamRecruitment.update({
        where: { id: current.id },
        data: { status: "CLOSED", closedReason: "CLOSED_BY_LEADER", closedAt: now },
        select: RECRUITMENT_SELECT,
      });
      return serializeRecruitment(closed, team, now);
    });
    return Response.json(result);
  };
}

interface LeaderScope {
  readonly team: TeamRow;
  readonly userId: string;
  readonly now: Date;
}

/** Chạy `write` dưới khóa đội để sĩ số và tin đang mở không đổi giữa lúc kiểm tra và lúc ghi. */
async function withLeaderTeam<T>(
  deps: RecruitmentDeps,
  request: Request,
  teamId: string,
  write: (tx: Prisma.TransactionClient, scope: LeaderScope) => Promise<T>,
): Promise<T> {
  const prisma = deps.prisma();
  const { userId } = await requireSession(prisma, request, deps.now());
  return prisma.$transaction(async (tx) => {
    await lockTeamForUpdate(tx, teamId);
    const team = await tx.team.findUnique({ where: { id: teamId }, select: TEAM_SELECT });
    const actor = team?.members.find((member) => member.userId === userId);
    if (team === null || actor === undefined) throw new ApiError("NOT_FOUND");
    if (actor.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");
    return write(tx, { team, userId, now: deps.now() });
  });
}

function closedReasonOf(row: RecruitmentRow, team: TeamRow, now: Date) {
  return teamRecruitmentClosedReason(
    {
      closedReason: row.closedReason,
      applyDeadline: row.applyDeadline,
      teamStatus: team.status,
      memberCount: team.members.length,
      competition: team.competition,
    },
    now,
  );
}

function requireOpenRecruitment(team: TeamRow, now: Date): RecruitmentRow {
  const latest = team.recruitments[0];
  if (latest === undefined || closedReasonOf(latest, team, now) !== null) {
    throw new ApiError("CONFLICT", {
      message: "Đội không có tin tuyển nào đang mở.",
      hint: "Đăng tin mới nếu đội vẫn cần thêm thành viên.",
    });
  }
  return latest;
}

function requireValidInput(
  input: { readonly slots: number; readonly applyDeadline: Date },
  team: TeamRow,
  now: Date,
): void {
  const openSeats = team.competition.maxTeamSize - team.members.length;
  const { registrationDeadline } = team.competition;
  const issue = checkTeamRecruitmentInput(input, { openSeats, registrationDeadline }, now);
  if (issue === null) return;
  const field =
    issue === "SLOTS_EXCEED_OPEN_SEATS"
      ? { field: "slots", message: `Đội chỉ còn ${openSeats} chỗ.` }
      : {
          field: "applyDeadline",
          message: "Chọn hạn trong tương lai và không sau hạn đăng ký của cuộc thi.",
        };
  throw new ApiError("VALIDATION_ERROR", { details: { fields: [{ location: "body", ...field }] } });
}

function withdrawnConflict(): ApiError {
  return new ApiError("CONFLICT", {
    message: "Đội đã rút khỏi cuộc thi.",
    hint: "Chỉ đội đang dự thi mới đăng được tin tuyển.",
  });
}

function serializeContent(row: RecruitmentRow) {
  return {
    recruitmentId: row.id,
    teamId: row.teamId,
    description: row.description,
    neededAxis: row.neededAxis,
    slots: row.slots,
    applyDeadline: row.applyDeadline.toISOString(),
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeRecruitment(row: RecruitmentRow, team: TeamRow, now: Date) {
  const closedReason = closedReasonOf(row, team, now);
  return {
    ...serializeContent(row),
    status: closedReason === null ? "OPEN" : "CLOSED",
    closedReason,
  };
}
