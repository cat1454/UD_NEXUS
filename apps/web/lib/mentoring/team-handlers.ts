// Bộ xử lý API-42, API-43, API-44 và API-160 (U09, QT9, T-094).
import {
  ACTIVE_MENTOR_BOOKING_STATUSES,
  ApiError,
  buildMentorBookingEvents,
  decideMentorBookingCancel,
  isMentorSessionOverlapping,
  mentorSessionQuota,
  pageMeta,
  toSkipTake,
} from "@ud-nexus/core";
import {
  appendAuditLog,
  enqueueEvent,
  toAuditCorrelationId,
  type Prisma,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { participatingTeams } from "@/lib/submissions/round-eligibility";
import { lockTeamForUpdate } from "@/lib/locks/team";

import type { MentoringHandlersDeps } from "./handlers";
import type {
  cancelTeamMentorBookingEndpoint,
  createTeamMentorBookingEndpoint,
  listAvailableMentorSlotsEndpoint,
  listTeamMentorBookingsEndpoint,
  listTeamMentorFeedbacksEndpoint,
} from "./team-endpoints";

type DbClient = PrismaClient | Prisma.TransactionClient;
type Deps = Pick<MentoringHandlersDeps, "prisma" | "now">;

const PRIVATE_NO_STORE = { "cache-control": "private, no-store" };
const activeStatus = { in: [...ACTIVE_MENTOR_BOOKING_STATUSES] };

const roundSelect = {
  id: true,
  seq: true,
  name: true,
  mentoringEnabled: true,
  mentorSessionsPerTeam: true,
} as const satisfies Prisma.RoundSelect;
type OpenRound = Prisma.RoundGetPayload<{ select: typeof roundSelect }>;

const bookingInclude = {
  round: { select: { name: true } },
  slot: {
    select: {
      startsAt: true,
      endsAt: true,
      meetingLink: true,
      mentorId: true,
      mentor: { select: { fullName: true } },
    },
  },
} as const satisfies Prisma.MentorBookingInclude;
type BookingRow = Prisma.MentorBookingGetPayload<{ include: typeof bookingInclude }>;

function serializeBooking(booking: BookingRow) {
  return {
    bookingId: booking.id,
    slotId: booking.slotId,
    roundId: booking.roundId,
    roundName: booking.round.name,
    mentorName: booking.slot.mentor.fullName,
    startsAt: booking.slot.startsAt.toISOString(),
    endsAt: booking.slot.endsAt.toISOString(),
    location: booking.status === "CANCELLED" ? null : booking.slot.meetingLink,
    status: booking.status as "BOOKED" | "DONE" | "CANCELLED",
  };
}

/** Người ngoài đội (kể cả đã rời đội) nhận 404 để không lộ đội có tồn tại. */
async function requireActiveMembership(db: DbClient, teamId: string, userId: string) {
  const membership = await db.teamMember.findFirst({
    where: { teamId, userId, leftAt: null },
    select: { role: true, competitionId: true },
  });
  if (membership === null) throw new ApiError("NOT_FOUND");
  return membership;
}

/** Vòng đang OPEN của cuộc thi đang diễn ra, theo thứ tự; khung giờ chung dùng vòng đầu tiên. */
async function listOpenRounds(db: DbClient, competitionId: string): Promise<OpenRound[]> {
  return db.round.findMany({
    where: { competitionId, status: "OPEN", competition: { status: "PUBLISHED" } },
    orderBy: { seq: "asc" },
    select: roundSelect,
  });
}

/** Từ vòng 2 đội phải có kết quả ADVANCED đã công bố; đội đã rút không được dự vòng nào (B02). */
async function canJoinRound(db: DbClient, teamId: string, competitionId: string, seq: number) {
  const team = await db.team.findFirst({
    where: { ...participatingTeams(competitionId, seq), id: teamId },
    select: { id: true },
  });
  return team !== null;
}

async function countUsedSessions(db: DbClient, teamId: string, roundId: string) {
  return db.mentorBooking.count({ where: { teamId, roundId, status: activeStatus } });
}

/** Giờ các buổi BOOKED/DONE của đội; đội không dự hai buổi trùng giờ, kể cả với hai Cố vấn. */
async function listTeamSessionTimes(db: DbClient, teamId: string) {
  const bookings = await db.mentorBooking.findMany({
    where: { teamId, status: activeStatus },
    select: { slot: { select: { startsAt: true, endsAt: true } } },
  });
  return bookings.map((booking) => booking.slot);
}

/** Cố vấn nhận được lịch của đội: lời mời còn hiệu lực và không đang được phân công chấm đội (QT9). */
async function listBookableMentorIds(
  db: DbClient,
  input: { readonly competitionId: string; readonly teamId: string; readonly mentorId?: string },
): Promise<string[]> {
  const [invitations, assignments] = await Promise.all([
    db.invitation.findMany({
      where: {
        kind: "MENTOR",
        status: "ACCEPTED",
        revokedAt: null,
        competitionId: input.competitionId,
        acceptedById: input.mentorId ?? { not: null },
      },
      select: { acceptedById: true },
    }),
    db.judgeAssignment.findMany({
      where: {
        competitionId: input.competitionId,
        status: { not: "REPLACED" },
        submission: { teamId: input.teamId },
      },
      select: { judgeId: true },
    }),
  ]);
  const judgeIds = new Set(assignments.map((row) => row.judgeId));
  return [
    ...new Set(
      invitations.flatMap(({ acceptedById }) =>
        acceptedById !== null && !judgeIds.has(acceptedById) ? [acceptedById] : [],
      ),
    ),
  ];
}

export function createListAvailableMentorSlotsHandler(
  deps: Deps,
): ApiHandler<typeof listAvailableMentorSlotsEndpoint> {
  return async ({ request, params, query }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireSession(prisma, request, now);
    const { competitionId } = params;

    const membership = await prisma.teamMember.findFirst({
      where: { competitionId, userId, leftAt: null },
      select: { teamId: true },
    });
    if (membership === null) {
      throw new ApiError("NOT_FOUND", {
        message: "Bạn chưa có đội trong cuộc thi này.",
        hint: "Tạo hoặc vào một đội trước khi xem khung giờ cố vấn.",
      });
    }
    const { teamId } = membership;

    const openRounds = await listOpenRounds(prisma, competitionId);
    const sharedRoundId = openRounds[0]?.id;
    const rounds = [];
    for (const round of openRounds) {
      if (query.roundId !== undefined && round.id !== query.roundId.toLowerCase()) continue;
      if (!round.mentoringEnabled || round.mentorSessionsPerTeam === null) continue;
      if (!(await canJoinRound(prisma, teamId, competitionId, round.seq))) continue;
      const used = await countUsedSessions(prisma, teamId, round.id);
      rounds.push({
        roundId: round.id,
        roundName: round.name,
        ...mentorSessionQuota(round.mentorSessionsPerTeam, used),
      });
    }

    const roundIds = rounds.map((round) => round.roundId);
    const slots =
      roundIds.length === 0
        ? []
        : await prisma.mentorSlot.findMany({
            where: {
              competitionId,
              isCancelled: false,
              mentorId: { in: await listBookableMentorIds(prisma, { competitionId, teamId }) },
              bookings: { none: { status: activeStatus } },
              startsAt: {
                gt: now,
                ...(query.from === undefined ? {} : { gte: new Date(query.from) }),
                ...(query.to === undefined ? {} : { lte: new Date(query.to) }),
              },
              NOT: (await listTeamSessionTimes(prisma, teamId)).map((session) => ({
                startsAt: { lt: session.endsAt },
                endsAt: { gt: session.startsAt },
              })),
              OR: [
                { roundId: { in: roundIds } },
                ...(sharedRoundId !== undefined && roundIds.includes(sharedRoundId)
                  ? [{ roundId: null }]
                  : []),
              ],
            },
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              roundId: true,
              mentorId: true,
              startsAt: true,
              endsAt: true,
              mentor: { select: { fullName: true } },
            },
          });

    return Response.json(
      {
        teamId,
        rounds,
        slots: slots.map((slot) => ({
          slotId: slot.id,
          roundId: slot.roundId ?? sharedRoundId,
          mentorId: slot.mentorId,
          mentorName: slot.mentor.fullName,
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
        })),
      },
      { headers: PRIVATE_NO_STORE },
    );
  };
}

/**
 * Khóa theo thứ tự chung: cuộc thi → đội → khung giờ. Khóa cuộc thi dùng chung với phân công Giám khảo,
 * cấu hình hạn mức, sửa khung giờ và rút Cố vấn, nên các điều kiện đọc sau đó không đổi tới lúc commit.
 */
async function lockTeamBookingScope(tx: Prisma.TransactionClient, teamId: string, userId: string) {
  const { competitionId } = await requireActiveMembership(tx, teamId, userId);
  await lockJudgingCompetition(tx, competitionId);
  await lockTeamForUpdate(tx, teamId);
  // Có thể vừa rời đội trong lúc chờ khóa.
  return requireActiveMembership(tx, teamId, userId);
}

async function requireBookableSlot(
  tx: Prisma.TransactionClient,
  input: {
    readonly slotId: string;
    readonly teamId: string;
    readonly competitionId: string;
    readonly now: Date;
  },
) {
  await tx.$queryRaw`SELECT id FROM mentor_slots WHERE id = ${input.slotId}::uuid FOR UPDATE`;
  const slot = await tx.mentorSlot.findFirst({
    where: { id: input.slotId, competitionId: input.competitionId },
    select: {
      id: true,
      roundId: true,
      mentorId: true,
      startsAt: true,
      endsAt: true,
      isCancelled: true,
      bookings: { where: { status: activeStatus }, select: { id: true }, take: 1 },
    },
  });
  if (slot === null) throw new ApiError("NOT_FOUND");
  if (slot.isCancelled || slot.startsAt.getTime() <= input.now.getTime()) {
    throw new ApiError("CONFLICT", {
      message: "Khung giờ đã bị hủy hoặc đã bắt đầu.",
      hint: "Tải lại danh sách và chọn khung giờ khác.",
    });
  }
  if (slot.bookings.length > 0) {
    throw new ApiError("CONFLICT", {
      message: "Khung giờ này vừa có đội khác đặt.",
      hint: "Tải lại danh sách và chọn khung giờ khác.",
    });
  }
  const mentorIds = await listBookableMentorIds(tx, { ...input, mentorId: slot.mentorId });
  if (mentorIds.length === 0) {
    // Không nêu lý do cụ thể để không lộ Giám khảo của đội.
    throw new ApiError("CONFLICT", {
      message: "Cố vấn này hiện không thể nhận lịch của đội.",
      hint: "Chọn khung giờ của Cố vấn khác.",
    });
  }
  const sessions = await listTeamSessionTimes(tx, input.teamId);
  if (sessions.some((session) => isMentorSessionOverlapping(session, slot))) {
    throw new ApiError("CONFLICT", {
      message: "Đội đã có buổi cố vấn khác trùng giờ này.",
      hint: "Chọn khung giờ khác hoặc hủy buổi đang trùng trước.",
    });
  }
  return slot;
}

async function requireBookableRound(
  tx: Prisma.TransactionClient,
  input: {
    readonly slotRoundId: string | null;
    readonly teamId: string;
    readonly competitionId: string;
  },
): Promise<OpenRound> {
  const openRounds = await listOpenRounds(tx, input.competitionId);
  const round =
    input.slotRoundId === null
      ? openRounds[0]
      : openRounds.find((candidate) => candidate.id === input.slotRoundId);
  if (round === undefined) throw new ApiError("ROUND_NOT_OPEN");
  if (!(await canJoinRound(tx, input.teamId, input.competitionId, round.seq))) {
    throw new ApiError("ROUND_NOT_OPEN", {
      message: "Đội không dự vòng thi này nên không thể đặt lịch cố vấn.",
      hint: "Kiểm tra trạng thái và kết quả vòng trước của đội.",
    });
  }
  if (!round.mentoringEnabled || round.mentorSessionsPerTeam === null) {
    throw new ApiError("CONFLICT", {
      message: "Vòng thi này chưa bật chế độ cố vấn.",
      hint: "Liên hệ Ban tổ chức để biết lịch cố vấn.",
    });
  }
  const used = await countUsedSessions(tx, input.teamId, round.id);
  if (mentorSessionQuota(round.mentorSessionsPerTeam, used).remainingSessions === 0) {
    throw new ApiError("MENTOR_QUOTA_EXCEEDED");
  }
  return round;
}

async function notifyBooking(
  tx: Prisma.TransactionClient,
  kind: "BOOKED" | "CANCELLED",
  booking: BookingRow,
) {
  const team = await tx.team.findUniqueOrThrow({
    where: { id: booking.teamId },
    select: { name: true, members: { where: { leftAt: null }, select: { userId: true } } },
  });
  const events = buildMentorBookingEvents(kind, {
    bookingId: booking.id,
    teamId: booking.teamId,
    teamName: team.name,
    mentorId: booking.slot.mentorId,
    memberIds: team.members.map((member) => member.userId),
    startsAt: booking.slot.startsAt,
  });
  for (const event of events) await enqueueEvent(tx, event);
}

export function createCreateTeamMentorBookingHandler(
  deps: Deps,
): ApiHandler<typeof createTeamMentorBookingEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const { teamId } = params;

    const created = await prisma.$transaction(async (tx) => {
      const { competitionId, role } = await lockTeamBookingScope(tx, teamId, userId);
      const now = deps.now();
      const slot = await requireBookableSlot(tx, {
        slotId: body.slotId,
        teamId,
        competitionId,
        now,
      });
      const round = await requireBookableRound(tx, {
        slotRoundId: slot.roundId,
        teamId,
        competitionId,
      });

      const booking = await tx.mentorBooking.create({
        data: { slotId: slot.id, teamId, roundId: round.id, status: "BOOKED", bookedById: userId },
        include: bookingInclude,
      });
      await appendAuditLog(tx, {
        actorId: userId,
        actorRole: role,
        action: "MENTOR_BOOKING_CREATED",
        targetType: "MENTOR_BOOKING",
        targetId: booking.id,
        afterData: { slotId: slot.id, teamId, roundId: round.id, status: "BOOKED" },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });
      await notifyBooking(tx, "BOOKED", booking);
      return serializeBooking(booking);
    });

    return Response.json(created, { status: 201, headers: PRIVATE_NO_STORE });
  };
}

export function createCancelTeamMentorBookingHandler(
  deps: Deps,
): ApiHandler<typeof cancelTeamMentorBookingEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const { teamId, bookingId } = params;

    await prisma.$transaction(async (tx) => {
      const { role } = await lockTeamBookingScope(tx, teamId, userId);
      // API-117 đổi booking sang DONE dưới cùng khóa cuộc thi nên trạng thái đọc ở đây là mới nhất.
      const booking = await tx.mentorBooking.findFirst({
        where: { id: bookingId, teamId },
        include: bookingInclude,
      });
      if (booking === null) throw new ApiError("NOT_FOUND");

      const now = deps.now();
      const decision = decideMentorBookingCancel(
        { status: booking.status, startsAt: booking.slot.startsAt },
        now,
      );
      if (decision === "ALREADY_CANCELLED") return;
      if (decision !== "CANCEL") {
        throw new ApiError("CONFLICT", {
          message:
            decision === "DONE"
              ? "Buổi cố vấn đã hoàn thành nên không thể hủy."
              : "Buổi cố vấn đã tới giờ nên không thể hủy.",
          hint: "Liên hệ Cố vấn hoặc Ban tổ chức nếu buổi hẹn có vấn đề.",
        });
      }

      await tx.mentorBooking.update({ where: { id: booking.id }, data: { status: "CANCELLED" } });
      await appendAuditLog(tx, {
        actorId: userId,
        actorRole: role,
        action: "MENTOR_BOOKING_CANCELLED",
        targetType: "MENTOR_BOOKING",
        targetId: booking.id,
        beforeData: { status: booking.status },
        afterData: { status: "CANCELLED" },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });
      await notifyBooking(tx, "CANCELLED", booking);
    });

    return new Response(null, { status: 204, headers: PRIVATE_NO_STORE });
  };
}

export function createListTeamMentorBookingsHandler(
  deps: Deps,
): ApiHandler<typeof listTeamMentorBookingsEndpoint> {
  return async ({ request, params, query }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    await requireActiveMembership(prisma, params.teamId, userId);

    const where = {
      teamId: params.teamId,
      ...(query.roundId === undefined ? {} : { roundId: query.roundId }),
      ...(query.status === undefined ? {} : { status: query.status }),
    };
    const [total, bookings] = await Promise.all([
      prisma.mentorBooking.count({ where }),
      prisma.mentorBooking.findMany({
        where,
        orderBy: [{ slot: { startsAt: "desc" } }, { id: "desc" }],
        include: bookingInclude,
        ...toSkipTake(query),
      }),
    ]);
    return Response.json(
      { data: bookings.map(serializeBooking), meta: pageMeta(query, total) },
      { headers: PRIVATE_NO_STORE },
    );
  };
}

export function createListTeamMentorFeedbacksHandler(
  deps: Deps,
): ApiHandler<typeof listTeamMentorFeedbacksEndpoint> {
  return async ({ request, params, query }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    await requireActiveMembership(prisma, params.teamId, userId);

    const feedbacks = await prisma.mentorFeedback.findMany({
      where: {
        teamId: params.teamId,
        ...(query.roundId === undefined ? {} : { booking: { roundId: query.roundId } }),
      },
      orderBy: [{ booking: { slot: { startsAt: "desc" } } }, { id: "desc" }],
      select: {
        id: true,
        content: true,
        createdAt: true,
        mentor: { select: { fullName: true } },
        booking: {
          select: {
            id: true,
            roundId: true,
            round: { select: { name: true } },
            slot: { select: { startsAt: true, endsAt: true } },
          },
        },
      },
    });
    return Response.json(
      feedbacks.map(({ id, content, createdAt, mentor, booking }) => ({
        feedbackId: id,
        bookingId: booking.id,
        roundId: booking.roundId,
        roundName: booking.round.name,
        mentorName: mentor.fullName,
        startsAt: booking.slot.startsAt.toISOString(),
        endsAt: booking.slot.endsAt.toISOString(),
        content,
        createdAt: createdAt.toISOString(),
      })),
      { headers: PRIVATE_NO_STORE },
    );
  };
}
