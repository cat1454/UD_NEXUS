import { loadJudgeEligibilityForTeams } from "@/lib/judging/eligibility-data";
// Bộ xử lý API-89 và API-90 (B03, QT3, T-072). Quyền theo đơn vị chủ quản cuộc thi; mọi truy vấn đội
// đều ràng buộc `competitionId` lấy từ đường dẫn sau khi đã kiểm quyền.
import { participatingTeams } from "@/lib/submissions/round-eligibility";
import {
  ApiError,
  assertAccess,
  buildNotifyEvent,
  classifyTeamForMonitoring,
  formatNotificationTime,
  NOTIFY_MAX_RECIPIENTS,
  pageMeta,
  pickCurrentRound,
  type TeamMonitorClassification,
  type TeamMonitorGroup,
} from "@ud-nexus/core";
import { appendAuditLog, enqueueEvent, type Prisma, type PrismaClient } from "@ud-nexus/db";
import { createHash } from "node:crypto";
import { z } from "zod";

import { apiRoute, type ApiHandler } from "@/lib/api/route";
import { readIdempotencyKey, runIdempotent, type IdempotencyRedis } from "@/lib/api/idempotency";
import { requirePrincipal } from "@/lib/auth/guard";

import {
  listMonitoredTeamsEndpoint,
  REMINDER_COOLDOWN_MINUTES,
  sendRemindersEndpoint,
} from "./teams-endpoints";

export interface OrganizerTeamsDeps {
  readonly prisma: () => PrismaClient;
  readonly redis: () => IdempotencyRedis;
  readonly now: () => Date;
}

const ORGANIZER_ROLES = ["LEAD", "COLLABORATOR"] as const;

interface MonitoredTeam extends TeamMonitorClassification {
  readonly id: string;
  readonly name: string;
  readonly status: string;
  readonly createdAt: Date;
  readonly submissionId: string | null;
  readonly memberIds: string[];
  readonly submissionStatus: string | null;
  readonly linkFixDeadline: Date | null;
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
    readonly seq: number;
    readonly id: string;
    readonly name: string;
    readonly status: string;
    readonly submissionDeadline: Date;
  } | null;
}

/** Kiểm quyền BTC của đơn vị chủ quản rồi xác định vòng; vòng khác cuộc thi là 404. */
async function resolveScope(
  prisma: Pick<PrismaClient, "competition" | "round">,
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
  assertAccess(principal, { scope: "competitionOrganizer", competition, roles: ORGANIZER_ROLES });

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

/** Phân nhóm đội đủ điều kiện của vòng đã chọn. Số đội mỗi cuộc thi nhỏ nên tính trong bộ nhớ. */
async function loadMonitoredTeams(
  prisma: Pick<PrismaClient, "team">,
  scope: Scope,
  keyword: string | undefined,
): Promise<MonitoredTeam[]> {
  const teams = await prisma.team.findMany({
    where: {
      ...participatingTeams(scope.competition.id, scope.round?.seq),
      ...(keyword === undefined ? {} : { name: { contains: keyword, mode: "insensitive" } }),
    },
    select: {
      id: true,
      name: true,
      status: true,
      createdAt: true,
      members: { where: { leftAt: null }, select: { id: true, userId: true, universityId: true } },
      submissions:
        scope.round === null
          ? { take: 0, select: { id: true, status: true, linkFixDeadline: true } }
          : {
              where: { roundId: scope.round.id },
              select: { id: true, status: true, linkFixDeadline: true },
            },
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
      submissionId: team.submissions[0]?.id ?? null,
      memberIds: team.members.map((m) => m.id),
      submissionStatus,
      linkFixDeadline: team.submissions[0]?.linkFixDeadline ?? null,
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
    return prisma.$transaction(
      async (tx) => {
        const scope = await resolveScope(tx, principal, params.competitionId, query.roundId);

        const teams = (await loadMonitoredTeams(tx, scope, query.keyword))
          .filter((team) => query.group === undefined || team.group === query.group)
          .sort(compareBy(query.sort));
        const start = (query.page - 1) * query.size;

        const page = teams.slice(start, start + query.size);
        const eligibility = new Map<string, Record<string, string>>(page.map((t) => [t.id, {}]));
        if (query.judging && page.length) {
          const judges = await tx.invitation.findMany({
            where: {
              kind: "JUDGE",
              competitionId: scope.competition.id,
              status: "ACCEPTED",
              revokedAt: null,
              acceptedById: { not: null },
            },
            select: { acceptedById: true },
            distinct: ["acceptedById"],
          });
          for (const { acceptedById: judgeId } of judges) {
            if (!judgeId) continue;
            const byTeam = await loadJudgeEligibilityForTeams(tx, {
              competitionId: scope.competition.id,
              judgeId,
              teamIds: page.map((t) => t.id),
            });
            for (const [id, entry] of byTeam) eligibility.get(id)![judgeId] = entry.status;
          }
          await applyLockedScoreEligibility(tx, scope.competition.id, page, eligibility);
        }
        return Response.json({
          data: page.map((team) => ({
            teamId: team.id,
            name: team.name,
            teamStatus: team.status,
            group: team.group,
            memberCount: team.eligibility.memberCount,
            universityCount: team.eligibility.universityCount,
            reasons: [...team.eligibility.reasons],
            submissionId: team.submissionId,
            ...(query.judging
              ? { judging: { memberIds: team.memberIds, eligibility: eligibility.get(team.id)! } }
              : {}),
            submissionStatus: team.submissionStatus,
            createdAt: team.createdAt.toISOString(),
          })),
          meta: pageMeta(query, teams.length),
        });
      },
      { isolationLevel: "RepeatableRead" },
    );
  };
}

/** Ô đã khóa điểm theo cùng quy tắc với xếp hạng, gồm cả giám khảo đã rút (API-168). */
async function applyLockedScoreEligibility(
  tx: Prisma.TransactionClient,
  competitionId: string,
  teams: readonly { readonly submissionId: string | null }[],
  eligibility: ReadonlyMap<string, Record<string, string>>,
) {
  const submissionIds = teams.flatMap(({ submissionId }) => (submissionId ? [submissionId] : []));
  const locked = await tx.judgeAssignment.findMany({
    where: {
      competitionId,
      submissionId: { in: submissionIds },
      status: "LOCKED",
      score: { status: "LOCKED" },
    },
    select: {
      judgeId: true,
      submission: { select: { teamId: true } },
      score: { select: { lockedAt: true } },
    },
  });
  const byJudge = new Map<string, Map<string, Date | null>>();
  for (const { judgeId, submission, score } of locked) {
    const lockedAt = byJudge.get(judgeId) ?? new Map<string, Date | null>();
    lockedAt.set(submission.teamId, score?.lockedAt ?? null);
    byJudge.set(judgeId, lockedAt);
  }
  for (const [judgeId, scoreLockedAtByTeam] of byJudge) {
    const byTeam = await loadJudgeEligibilityForTeams(tx, {
      competitionId,
      judgeId,
      teamIds: [...scoreLockedAtByTeam.keys()],
      scoreLockedAtByTeam,
    });
    for (const [teamId, { status }] of byTeam) eligibility.get(teamId)![judgeId] = status;
  }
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
  dedupeBase: string,
  recipientIds: readonly string[],
  repair = false,
) {
  const body = repair
    ? [message, "Đội đã nộp bài nhưng cần sửa đường dẫn. Hãy kiểm tra hạn sửa riêng trong bài nộp."]
        .filter(Boolean)
        .join(" ")
    : [
        message ?? DEFAULT_MESSAGES[group],
        `${scope.round.name} hết hạn nộp lúc ${formatNotificationTime(scope.round.submissionDeadline)}.`,
      ].join(" ");
  const events = [];
  for (let start = 0; start < recipientIds.length; start += NOTIFY_MAX_RECIPIENTS) {
    events.push(
      buildNotifyEvent({
        aggregateType: "COMPETITION",
        aggregateId: scope.competition.id,
        dedupeKey: `${dedupeBase}:${start / NOTIFY_MAX_RECIPIENTS}`,
        type: "DEADLINE_REMINDER",
        eventGroup: "DEADLINE",
        recipientIds: recipientIds.slice(start, start + NOTIFY_MAX_RECIPIENTS),
        title: repair ? "Nhắc sửa đường dẫn bài nộp" : "Nhắc hạn nộp bài",
        body,
        linkPath: "/competitions",
      }),
    );
  }
  return events;
}

/**
 * Khóa tra nhật ký gửi trong 24 giờ, dùng cả khi Redis mất dữ liệu hoặc gián đoạn.
 */
function reminderDedupeBase(userId: string, competitionId: string, key: string): string {
  const digest = createHash("sha256").update(`${userId}:${competitionId}:${key}`).digest("hex");
  return `reminder:${digest.slice(0, 40)}`;
}

const REMINDER_COOLDOWN_MS = REMINDER_COOLDOWN_MINUTES * 60_000;

/** Mỗi nhóm đội của một vòng chỉ nhận một lượt nhắc trong khoảng nghỉ, dù ai trong BTC gửi. */
async function assertReminderCooldown(
  tx: Prisma.TransactionClient,
  competitionId: string,
  roundId: string,
  group: TeamMonitorGroup,
  now: Date,
): Promise<void> {
  const latest = await tx.auditLog.findFirst({
    where: {
      action: "ROUND_REMINDERS_SENT",
      targetType: "COMPETITION",
      targetId: competitionId,
      createdAt: { gt: new Date(now.getTime() - REMINDER_COOLDOWN_MS) },
      AND: [
        { afterData: { path: ["roundId"], equals: roundId } },
        { afterData: { path: ["group"], equals: group } },
        // Lượt không có ai nhận thì chưa làm phiền ai.
        { afterData: { path: ["recipientCount"], gt: 0 } },
      ],
    },
    select: { createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  if (latest === null) return;
  const nextAt = new Date(latest.createdAt.getTime() + REMINDER_COOLDOWN_MS);
  throw new ApiError("RATE_LIMITED", {
    message: `Nhóm này vừa được nhắc. Mỗi nhóm chỉ nhắc lại sau ${REMINDER_COOLDOWN_MINUTES} phút.`,
    hint: `Gửi lại được từ ${formatNotificationTime(nextAt)}.`,
    details: { retryAfterSeconds: Math.ceil((nextAt.getTime() - now.getTime()) / 1000) },
  });
}

const keyIsUuid = z.uuid();

/** Header bắt buộc và phải là UUID theo api.json; lớp dùng chung chỉ kiểm định dạng chung. */
function requireUuidKey(request: Request): string {
  const key = readIdempotencyKey(request);
  if (key !== null && keyIsUuid.safeParse(key).success) return key.toLowerCase();
  throw new ApiError("VALIDATION_ERROR", {
    details: {
      fields: [
        {
          location: "header",
          field: "Idempotency-Key",
          message: "Bắt buộc gửi header Idempotency-Key là UUID.",
        },
      ],
    },
  });
}

export function createSendRemindersHandler(
  deps: OrganizerTeamsDeps,
): ApiHandler<typeof sendRemindersEndpoint> {
  return async ({ params, body, request }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const key = requireUuidKey(request);
    const scope = await resolveScope(prisma, principal, params.competitionId, body.roundId);
    const dedupeBase = reminderDedupeBase(principal.userId, scope.competition.id, key);

    const fingerprint = { competitionId: scope.competition.id, ...body };
    const digest = createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex");
    return runIdempotent(
      {
        redis: deps.redis(),
        request,
        userId: principal.userId,
        fingerprint,
      },
      async () => {
        const recipientCount = await prisma.$transaction(async (tx) => {
          // Lưu cả lượt gửi rỗng. Khóa cùng giao dịch ngăn hai lượt ghi khi Redis gián đoạn.
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${dedupeBase}, 0))`;
          const now = deps.now();
          const prior = await tx.auditLog.findFirst({
            where: {
              action: "ROUND_REMINDERS_SENT",
              actorId: principal.userId,
              targetType: "COMPETITION",
              targetId: scope.competition.id,
              createdAt: { gt: new Date(now.getTime() - 86_400_000) },
              afterData: { path: ["key"], equals: dedupeBase },
            },
            select: { afterData: true },
            orderBy: { id: "desc" },
          });
          if (prior) {
            const receipt = z
              .object({ digest: z.string(), recipientCount: z.number() })
              .parse(prior.afterData);
            if (receipt.digest !== digest) throw new ApiError("CONFLICT");
            return receipt.recipientCount;
          }
          if (!scope.round)
            throw new ApiError("CONFLICT", { hint: "Cuộc thi chưa có vòng thi để nhắc hạn." });
          const round = await tx.round.findUniqueOrThrow({
            where: { id: scope.round.id },
            select: { id: true, seq: true, name: true, status: true, submissionDeadline: true },
          });
          // Khóa theo vòng và nhóm để hai người trong BTC không cùng lọt qua khoảng nghỉ.
          const cooldownKey = `reminder-cooldown:${round.id}:${body.group}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${cooldownKey}, 0))`;
          await assertReminderCooldown(tx, scope.competition.id, round.id, body.group, now);
          const accepting = round.status === "OPEN" && round.submissionDeadline > now;
          const eventKey = dedupeBase + ":" + now.getTime();
          const teams = (await loadMonitoredTeams(tx, scope, undefined)).filter(
            (team) =>
              team.group === body.group &&
              (team.submissionStatus === "LINK_FIX_REQUIRED"
                ? team.linkFixDeadline !== null && team.linkFixDeadline > now
                : accepting),
          );
          if (!accepting && teams.length === 0)
            throw new ApiError("CONFLICT", { hint: "Vòng không còn nhận bài." });
          const recipientIds = [...new Set(teams.flatMap((team) => team.memberUserIds))].sort();
          const repairs = new Set(
            teams
              .filter((team) => team.submissionStatus === "LINK_FIX_REQUIRED")
              .flatMap((team) => team.memberUserIds),
          );
          const events = [
            ...reminderEvents(
              { ...scope, round },
              body.group,
              body.message,
              eventKey,
              recipientIds.filter((id) => !repairs.has(id)),
            ),
            ...reminderEvents(
              { ...scope, round },
              body.group,
              body.message,
              eventKey + ":fix",
              recipientIds.filter((id) => repairs.has(id)),
              true,
            ),
          ];

          for (const event of events) await enqueueEvent(tx, event);
          await appendAuditLog(tx, {
            actorId: principal.userId,
            action: "ROUND_REMINDERS_SENT",
            targetType: "COMPETITION",
            targetId: scope.competition.id,
            createdAt: now,
            afterData: {
              key: dedupeBase,
              digest,
              roundId: round.id,
              group: body.group,
              recipientCount: recipientIds.length,
            },
          });
          return recipientIds.length;
        });
        return Response.json({ recipientCount }, { status: 202 });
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
