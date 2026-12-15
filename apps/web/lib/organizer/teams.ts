// Bộ xử lý API-89 và API-90 (B03, QT3, T-072). Quyền theo đơn vị chủ quản cuộc thi; mọi truy vấn đội
// đều ràng buộc `competitionId` lấy từ đường dẫn sau khi đã kiểm quyền.
import {
  ApiError,
  assertAccess,
  buildNotifyEvent,
  classifyTeamForMonitoring,
  NOTIFY_MAX_RECIPIENTS,
  pageMeta,
  pickCurrentRound,
  type TeamMonitorClassification,
  type TeamMonitorGroup,
} from "@ud-nexus/core";
import { enqueueEvent, type PrismaClient } from "@ud-nexus/db";

import { apiRoute, type ApiHandler } from "@/lib/api/route";
import { readIdempotencyKey, runIdempotent, type IdempotencyStore } from "@/lib/api/idempotency";
import { requirePrincipal } from "@/lib/auth/guard";

import { listMonitoredTeamsEndpoint, sendRemindersEndpoint } from "./teams-endpoints";

export interface OrganizerTeamsDeps {
  readonly prisma: () => PrismaClient;
  readonly idempotency: () => IdempotencyStore;
  readonly now: () => Date;
}

const ORGANIZER_ROLES = ["LEAD", "COLLABORATOR"] as const;

interface MonitoredTeam extends TeamMonitorClassification {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly submissionStatus: string | null;
  readonly memberUserIds: readonly string[];
}

interface Scope {
  readonly competition: {
    readonly id: string;
    readonly minTeamSize: number;
    readonly maxTeamSize: number;
    readonly minUniversities: number;
  };
  readonly round: {
    readonly id: string;
    readonly name: string;
    readonly submissionDeadline: Date;
  } | null;
}

/** Kiểm quyền BTC của đơn vị chủ quản rồi xác định vòng; vòng khác cuộc thi là 404. */
async function resolveScope(
  prisma: PrismaClient,
  principal: Parameters<typeof assertAccess>[0],
  competitionId: string,
  roundId: string | undefined,
): Promise<Scope> {
  const competition = await prisma.competition.findUnique({
    where: { id: competitionId },
    select: {
      id: true,
      organizerUnitId: true,
      minTeamSize: true,
      maxTeamSize: true,
      minUniversities: true,
    },
  });
  if (competition === null) throw new ApiError("NOT_FOUND");
  assertAccess(principal, { scope: "competition", competition, roles: ORGANIZER_ROLES });

  const rounds = await prisma.round.findMany({
    where: { competitionId: competition.id },
    select: { id: true, seq: true, status: true, name: true, submissionDeadline: true },
  });
  const round =
    roundId === undefined
      ? pickCurrentRound(rounds)
      : (rounds.find((r) => r.id === roundId) ?? null);
  if (roundId !== undefined && round === null) throw new ApiError("NOT_FOUND");
  return { competition, round };
}

/** Phân nhóm mọi đội chưa rút lui của cuộc thi. Số đội mỗi cuộc thi nhỏ nên tính trong bộ nhớ. */
async function loadMonitoredTeams(
  prisma: PrismaClient,
  scope: Scope,
  keyword: string | undefined,
): Promise<MonitoredTeam[]> {
  const teams = await prisma.team.findMany({
    where: {
      competitionId: scope.competition.id,
      status: { not: "WITHDRAWN" },
      ...(keyword === undefined ? {} : { name: { contains: keyword, mode: "insensitive" } }),
    },
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
      members: { where: { leftAt: null }, select: { userId: true, universityId: true } },
      submissions:
        scope.round === null
          ? { take: 0, select: { status: true } }
          : { where: { roundId: scope.round.id }, select: { status: true } },
    },
  });
  return teams.map((team) => {
    const submissionStatus = team.submissions[0]?.status ?? null;
    const classification = classifyTeamForMonitoring(
      team.members,
      scope.competition,
      submissionStatus,
    );
    return {
      ...classification,
      id: team.id,
      name: team.name,
      status: team.status,
      createdAt: team.createdAt,
      submissionStatus,
      memberUserIds: team.members.map((member) => member.userId),
    };
  });
}

function compareBy(sort: string): (a: MonitoredTeam, b: MonitoredTeam) => number {
  const [field, direction] = sort.split(",");
  const sign = direction === "asc" ? 1 : -1;
  return (a, b) => {
    const order =
      field === "name"
        ? a.name.localeCompare(b.name, "vi")
        : a.createdAt.getTime() - b.createdAt.getTime();
    return order !== 0 ? sign * order : sign * a.id.localeCompare(b.id);
  };
}

export function createListMonitoredTeamsHandler(
  deps: OrganizerTeamsDeps,
): ApiHandler<typeof listMonitoredTeamsEndpoint> {
  return async ({ params, query, request }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const scope = await resolveScope(prisma, principal, params.competitionId, query.roundId);

    const teams = (await loadMonitoredTeams(prisma, scope, query.keyword))
      .filter((team) => query.group === undefined || team.group === query.group)
      .sort(compareBy(query.sort));
    const start = (query.page - 1) * query.size;

    return Response.json({
      data: teams.slice(start, start + query.size).map((team) => ({
        teamId: team.id,
        name: team.name,
        teamStatus: team.status,
        group: team.group,
        memberCount: team.eligibility.memberCount,
        universityCount: team.eligibility.universityCount,
        reasons: [...team.eligibility.reasons],
        submissionStatus: team.submissionStatus,
        createdAt: team.createdAt.toISOString(),
      })),
      meta: pageMeta(query, teams.length),
    });
  };
}

const DEFAULT_MESSAGES: Readonly<Record<TeamMonitorGroup, string>> = {
  DRAFT_NOT_SUBMITTED: "Đội của bạn chưa nộp bài chính thức.",
  NOT_INTER_SCHOOL: "Đội của bạn chưa đạt điều kiện quy mô hoặc liên trường.",
  SUBMITTED: "Đội của bạn đã nộp bài hợp lệ.",
};

function reminderEvents(
  scope: Scope & { readonly round: NonNullable<Scope["round"]> },
  group: TeamMonitorGroup,
  message: string | undefined,
  idempotencyKey: string,
  recipientIds: readonly string[],
) {
  const body = [
    message ?? DEFAULT_MESSAGES[group],
    `${scope.round.name} hết hạn nộp lúc ${scope.round.submissionDeadline.toISOString()} (UTC).`,
  ].join(" ");
  const events = [];
  for (let start = 0; start < recipientIds.length; start += NOTIFY_MAX_RECIPIENTS) {
    events.push(
      buildNotifyEvent({
        aggregateType: "COMPETITION",
        aggregateId: scope.competition.id,
        dedupeKey: `reminder:${scope.competition.id}:${idempotencyKey}:${start / NOTIFY_MAX_RECIPIENTS}`,
        type: "DEADLINE_REMINDER",
        eventGroup: "DEADLINE",
        recipientIds: recipientIds.slice(start, start + NOTIFY_MAX_RECIPIENTS),
        title: "Nhắc hạn nộp bài",
        body,
        linkPath: `/competitions/${scope.competition.id}`,
      }),
    );
  }
  return events;
}

export function createSendRemindersHandler(
  deps: OrganizerTeamsDeps,
): ApiHandler<typeof sendRemindersEndpoint> {
  return async ({ params, body, request }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const key = readIdempotencyKey(request);
    const scope = await resolveScope(prisma, principal, params.competitionId, body.roundId);

    return runIdempotent(
      deps.idempotency(),
      {
        userId: principal.userId,
        method: request.method,
        path: new URL(request.url).pathname,
        key,
      },
      async () => {
        if (scope.round === null) {
          throw new ApiError("CONFLICT", { hint: "Cuộc thi chưa có vòng thi để nhắc hạn." });
        }
        const round = scope.round;
        const teams = (await loadMonitoredTeams(prisma, scope, undefined)).filter(
          (team) => team.group === body.group,
        );
        const recipientIds = [...new Set(teams.flatMap((team) => team.memberUserIds))].sort();
        if (recipientIds.length > 0) {
          const events = reminderEvents(
            { ...scope, round },
            body.group,
            body.message,
            key,
            recipientIds,
          );
          await prisma.$transaction(async (tx) => {
            for (const event of events) await enqueueEvent(tx, event);
          });
        }
        return Response.json({ recipientCount: recipientIds.length }, { status: 202 });
      },
    );
  };
}

export function organizerTeamsRoutes(deps: OrganizerTeamsDeps) {
  return {
    list: apiRoute(listMonitoredTeamsEndpoint, createListMonitoredTeamsHandler(deps)),
    remind: apiRoute(sendRemindersEndpoint, createSendRemindersHandler(deps)),
  };
}
