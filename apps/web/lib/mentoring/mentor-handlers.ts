import {
  ApiError,
  extractDraftPayloadFromVersionContent,
  formatNotificationTime,
  type MentorSessionTime,
} from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { lockJudgingCompetition } from "@/lib/locks/judging-competition";
import { mentoringHandlersDeps, type MentoringHandlersDeps } from "./handlers";
import type {
  createMentorFeedbackEndpoint,
  createMentorSlotEndpoint,
  deleteMentorSlotEndpoint,
  getMentorBookingSubmissionDraftEndpoint,
  listMentorBookingsEndpoint,
  listMentorSlotsEndpoint,
  updateMentorSlotEndpoint,
} from "./mentor-endpoints";

export { mentoringHandlersDeps, type MentoringHandlersDeps };

type DbClient = PrismaClient | Prisma.TransactionClient;

const ACTIVE_BOOKING_STATUSES = ["BOOKED", "DONE"] as const;

async function hasActiveMentorGrant(
  db: DbClient,
  userId: string,
  competitionId: string,
): Promise<boolean> {
  const invitation = await db.invitation.findFirst({
    where: {
      kind: "MENTOR",
      status: "ACCEPTED",
      revokedAt: null,
      acceptedById: userId,
      competitionId,
    },
    select: { id: true },
  });
  return invitation !== null;
}

async function listActiveMentorCompetitionIds(db: DbClient, userId: string): Promise<string[]> {
  const invitations = await db.invitation.findMany({
    where: {
      kind: "MENTOR",
      status: "ACCEPTED",
      revokedAt: null,
      acceptedById: userId,
      competitionId: { not: null },
    },
    select: { competitionId: true },
  });
  return [...new Set(invitations.flatMap((row) => (row.competitionId ? [row.competitionId] : [])))];
}

/**
 * Một Cố vấn không mở hai khung giờ chồng nhau, kể cả ở hai cuộc thi, để hai đội không hẹn cùng lúc.
 * Khóa theo Cố vấn vì khóa cuộc thi không tuần tự hóa được hai cuộc thi khác nhau.
 */
async function assertMentorIsFree(
  tx: Prisma.TransactionClient,
  mentorId: string,
  { startsAt, endsAt }: MentorSessionTime,
  exceptSlotId?: string,
): Promise<void> {
  const lockKey = `mentor-slots:${mentorId}`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
  // Cùng quy tắc với isMentorSessionOverlapping: khung nối tiếp nhau không tính là trùng.
  const overlapping = await tx.mentorSlot.findFirst({
    where: {
      mentorId,
      isCancelled: false,
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
      ...(exceptSlotId === undefined ? {} : { id: { not: exceptSlotId } }),
    },
    orderBy: { startsAt: "asc" },
    select: { startsAt: true, endsAt: true, competition: { select: { title: true } } },
  });
  if (overlapping === null) return;
  throw new ApiError("CONFLICT", {
    message: "Bạn đã có khung giờ cố vấn khác trùng giờ này.",
    hint: `Khung bị trùng thuộc "${overlapping.competition.title}", từ ${formatNotificationTime(overlapping.startsAt)} đến ${formatNotificationTime(overlapping.endsAt)}. Chọn giờ khác hoặc xóa khung đó trước.`,
  });
}

function serializeSlot(slot: {
  id: string;
  competitionId: string;
  competition: { title: string };
  roundId: string | null;
  round: { name: string } | null;
  startsAt: Date;
  endsAt: Date;
  meetingLink: string | null;
  isCancelled: boolean;
  bookings: readonly {
    id: string;
    teamId: string;
    status: string;
    team: { name: string };
  }[];
}) {
  const active = slot.bookings.find((b) => b.status === "BOOKED" || b.status === "DONE") ?? null;
  return {
    id: slot.id,
    competitionId: slot.competitionId,
    competitionTitle: slot.competition.title,
    roundId: slot.roundId,
    roundName: slot.round?.name ?? null,
    startsAt: slot.startsAt.toISOString(),
    endsAt: slot.endsAt.toISOString(),
    location: slot.meetingLink,
    isCancelled: slot.isCancelled,
    hasBooking: active !== null,
    activeBooking: active
      ? {
          id: active.id,
          teamId: active.teamId,
          teamName: active.team.name,
          status: active.status as "BOOKED" | "DONE" | "CANCELLED",
        }
      : null,
  };
}

function serializeBooking(booking: {
  id: string;
  slotId: string;
  roundId: string;
  status: string;
  createdAt: Date;
  round: { name: string };
  teamId: string;
  team: { name: string };
  slot: {
    competitionId: string;
    startsAt: Date;
    endsAt: Date;
    meetingLink: string | null;
    competition: { title: string };
  };
  feedback: {
    id: string;
    bookingId: string;
    mentorId: string;
    teamId: string;
    content: string;
    createdAt: Date;
    updatedAt: Date;
  } | null;
}) {
  return {
    bookingId: booking.id,
    slotId: booking.slotId,
    competitionId: booking.slot.competitionId,
    competitionTitle: booking.slot.competition.title,
    roundId: booking.roundId,
    roundName: booking.round.name,
    teamId: booking.teamId,
    teamName: booking.team.name,
    startsAt: booking.slot.startsAt.toISOString(),
    endsAt: booking.slot.endsAt.toISOString(),
    location: booking.slot.meetingLink,
    status: booking.status as "BOOKED" | "DONE" | "CANCELLED",
    createdAt: booking.createdAt.toISOString(),
    feedback: booking.feedback
      ? {
          id: booking.feedback.id,
          bookingId: booking.feedback.bookingId,
          mentorId: booking.feedback.mentorId,
          teamId: booking.feedback.teamId,
          content: booking.feedback.content,
          createdAt: booking.feedback.createdAt.toISOString(),
          updatedAt: booking.feedback.updatedAt.toISOString(),
        }
      : null,
  };
}

function isOfficialSnapshotFile(content: unknown, fileId: string): boolean {
  if (typeof content !== "object" || content === null || Array.isArray(content)) return false;
  const filesSnapshot = (content as { filesSnapshot?: unknown }).filesSnapshot;
  if (!Array.isArray(filesSnapshot)) return false;
  return filesSnapshot.some(
    (item) =>
      typeof item === "object" &&
      item !== null &&
      "fileId" in item &&
      (item as { fileId?: unknown }).fileId === fileId,
  );
}

const slotInclude = {
  competition: { select: { title: true } },
  round: { select: { name: true } },
  bookings: {
    where: { status: { in: ["BOOKED", "DONE"] } },
    select: {
      id: true,
      teamId: true,
      status: true,
      team: { select: { name: true } },
    },
    take: 1,
  },
} satisfies Prisma.MentorSlotInclude;

const bookingInclude = {
  round: { select: { name: true } },
  team: { select: { name: true } },
  slot: {
    select: {
      competitionId: true,
      startsAt: true,
      endsAt: true,
      meetingLink: true,
      competition: { select: { title: true } },
    },
  },
  feedback: {
    select: {
      id: true,
      bookingId: true,
      mentorId: true,
      teamId: true,
      content: true,
      createdAt: true,
      updatedAt: true,
    },
  },
} as const;

export function createListMentorSlotsHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof listMentorSlotsEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());

    let competitionIds: string[];
    if (query.competitionId !== undefined) {
      const allowed = await hasActiveMentorGrant(prisma, principal.userId, query.competitionId);
      if (!allowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Bạn chưa chấp nhận lời mời làm Cố vấn cho cuộc thi này.",
          hint: "Kiểm tra lại lời mời Cố vấn hoặc chọn cuộc thi khác.",
        });
      }
      competitionIds = [query.competitionId];
    } else {
      competitionIds = await listActiveMentorCompetitionIds(prisma, principal.userId);
    }

    if (competitionIds.length === 0) {
      return Response.json([], { headers: { "cache-control": "private, no-store" } });
    }

    const slots = await prisma.mentorSlot.findMany({
      where: {
        mentorId: principal.userId,
        competitionId: { in: competitionIds },
      },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      include: slotInclude,
    });

    return Response.json(slots.map(serializeSlot), {
      headers: { "cache-control": "private, no-store" },
    });
  };
}

export function createCreateMentorSlotHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof createMentorSlotEndpoint> {
  return async ({ request, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const principal = await deps.principal(prisma, request, now);

    const startsAt = new Date(body.startsAt);
    const endsAt = new Date(body.endsAt);
    if (endsAt.getTime() <= startsAt.getTime()) {
      throw new ApiError("VALIDATION_ERROR", {
        message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
      });
    }

    const created = await prisma.$transaction(async (tx) => {
      // Check mentor grant before competition lookup so DRAFT/non-existent competition IDs are never leaked.
      const preCheckAllowed = await hasActiveMentorGrant(tx, principal.userId, body.competitionId);
      if (!preCheckAllowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Bạn chưa chấp nhận lời mời làm Cố vấn cho cuộc thi này.",
          hint: "Chấp nhận lời mời Cố vấn trước khi tạo khung giờ.",
        });
      }

      // Lock competition first — same lock order as API-168 (revoke mentor) and QT9 writes.
      const competition = await lockJudgingCompetition(tx, body.competitionId);
      const allowed = await hasActiveMentorGrant(tx, principal.userId, competition.id);
      if (!allowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Bạn chưa chấp nhận lời mời làm Cố vấn cho cuộc thi này.",
          hint: "Chấp nhận lời mời Cố vấn trước khi tạo khung giờ.",
        });
      }

      const compStatus = await tx.competition.findUniqueOrThrow({
        where: { id: competition.id },
        select: { status: true },
      });
      if (compStatus.status === "DRAFT" || compStatus.status === "ARCHIVED") {
        throw new ApiError("CONFLICT", {
          message: "Cuộc thi chưa mở hoặc đã lưu trữ nên không thể tạo khung giờ cố vấn.",
          hint: "Chọn một cuộc thi đang diễn ra để tạo khung giờ.",
        });
      }

      if (body.roundId !== undefined && body.roundId !== null) {
        const round = await tx.round.findFirst({
          where: { id: body.roundId, competitionId: competition.id },
          select: { id: true, status: true, mentoringEnabled: true },
        });
        if (round === null) {
          throw new ApiError("VALIDATION_ERROR", {
            message: "Vòng thi không thuộc cuộc thi đã chọn.",
            hint: "Chọn lại vòng thi thuộc đúng cuộc thi hoặc để trống cho khung giờ chung.",
          });
        }
        if (!round.mentoringEnabled || round.status === "DONE") {
          throw new ApiError("CONFLICT", {
            message: "Vòng thi chưa bật cố vấn hoặc đã kết thúc nên không thể tạo khung giờ.",
            hint: "Liên hệ Ban tổ chức để bật chế độ cố vấn hoặc chọn vòng thi khác.",
          });
        }
      }

      await assertMentorIsFree(tx, principal.userId, { startsAt, endsAt });

      const slot = await tx.mentorSlot.create({
        data: {
          competitionId: competition.id,
          roundId: body.roundId ?? null,
          mentorId: principal.userId,
          startsAt,
          endsAt,
          meetingLink: body.location ?? null,
        },
        include: slotInclude,
      });

      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: "MENTOR",
        action: "MENTOR_SLOT_CREATED",
        targetType: "MENTOR_SLOT",
        targetId: slot.id,
        afterData: {
          competitionId: slot.competitionId,
          roundId: slot.roundId,
          startsAt: slot.startsAt.toISOString(),
          endsAt: slot.endsAt.toISOString(),
          location: slot.meetingLink,
        },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });

      return serializeSlot(slot);
    });

    return Response.json(created, {
      status: 201,
      headers: { "cache-control": "private, no-store" },
    });
  };
}

export function createUpdateMentorSlotHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof updateMentorSlotEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const principal = await deps.principal(prisma, request, now);

    const updated = await prisma.$transaction(async (tx) => {
      const scope = await tx.mentorSlot.findUnique({
        where: { id: params.slotId },
        select: { competitionId: true, mentorId: true },
      });
      if (scope === null || scope.mentorId !== principal.userId) {
        throw new ApiError("NOT_FOUND");
      }

      // Lock competition first, then verify live mentor grant, then lock mentor_slots row.
      await lockJudgingCompetition(tx, scope.competitionId);

      const allowed = await hasActiveMentorGrant(tx, principal.userId, scope.competitionId);
      if (!allowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Quyền Cố vấn của bạn tại cuộc thi này không còn hiệu lực.",
        });
      }

      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM mentor_slots WHERE id = ${params.slotId}::uuid FOR UPDATE
      `;
      if (locked.length !== 1) throw new ApiError("NOT_FOUND");

      const existing = await tx.mentorSlot.findUniqueOrThrow({
        where: { id: params.slotId },
        include: {
          bookings: {
            where: { status: { in: [...ACTIVE_BOOKING_STATUSES] } },
            select: { id: true },
            take: 1,
          },
        },
      });

      if (existing.mentorId !== principal.userId) {
        throw new ApiError("NOT_FOUND");
      }

      if (existing.isCancelled) {
        throw new ApiError("CONFLICT", {
          message: "Khung giờ đã bị hủy nên không thể chỉnh sửa.",
          hint: "Tạo một khung giờ mới thay thế.",
        });
      }

      if (existing.bookings.length > 0) {
        throw new ApiError("SLOT_HAS_BOOKING", {
          message: "Khung giờ đã có đội đăng ký nên không thể chỉnh sửa.",
          hint: "Liên hệ đội đã đăng ký để đổi khung giờ trước khi chỉnh sửa.",
        });
      }

      const nextStartsAt =
        body.startsAt !== undefined ? new Date(body.startsAt) : existing.startsAt;
      const nextEndsAt = body.endsAt !== undefined ? new Date(body.endsAt) : existing.endsAt;
      if (nextEndsAt.getTime() <= nextStartsAt.getTime()) {
        throw new ApiError("VALIDATION_ERROR", {
          message: "Thời gian kết thúc phải sau thời gian bắt đầu.",
        });
      }

      // Khung đã chồng giờ từ trước vẫn đổi được địa điểm.
      const isTimeChanged =
        nextStartsAt.getTime() !== existing.startsAt.getTime() ||
        nextEndsAt.getTime() !== existing.endsAt.getTime();
      if (isTimeChanged) {
        const nextTime = { startsAt: nextStartsAt, endsAt: nextEndsAt };
        await assertMentorIsFree(tx, principal.userId, nextTime, existing.id);
      }

      const nextLocation = body.location !== undefined ? body.location : existing.meetingLink;

      const saved = await tx.mentorSlot.update({
        where: { id: existing.id },
        data: {
          startsAt: nextStartsAt,
          endsAt: nextEndsAt,
          meetingLink: nextLocation,
        },
        include: slotInclude,
      });

      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: "MENTOR",
        action: "MENTOR_SLOT_UPDATED",
        targetType: "MENTOR_SLOT",
        targetId: saved.id,
        beforeData: {
          startsAt: existing.startsAt.toISOString(),
          endsAt: existing.endsAt.toISOString(),
          location: existing.meetingLink,
        },
        afterData: {
          startsAt: saved.startsAt.toISOString(),
          endsAt: saved.endsAt.toISOString(),
          location: saved.meetingLink,
        },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });

      return serializeSlot(saved);
    });

    return Response.json(updated, {
      headers: { "cache-control": "private, no-store" },
    });
  };
}

export function createDeleteMentorSlotHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof deleteMentorSlotEndpoint> {
  return async ({ request, params, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const principal = await deps.principal(prisma, request, now);

    const action = await prisma.$transaction(async (tx) => {
      const scope = await tx.mentorSlot.findUnique({
        where: { id: params.slotId },
        select: { competitionId: true, mentorId: true },
      });
      if (scope === null || scope.mentorId !== principal.userId) {
        throw new ApiError("NOT_FOUND");
      }

      // Lock competition first, then verify live mentor grant, then lock mentor_slots row.
      await lockJudgingCompetition(tx, scope.competitionId);

      const allowed = await hasActiveMentorGrant(tx, principal.userId, scope.competitionId);
      if (!allowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Quyền Cố vấn của bạn tại cuộc thi này không còn hiệu lực.",
        });
      }

      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM mentor_slots WHERE id = ${params.slotId}::uuid FOR UPDATE
      `;
      if (locked.length !== 1) throw new ApiError("NOT_FOUND");

      const existing = await tx.mentorSlot.findUniqueOrThrow({
        where: { id: params.slotId },
        include: {
          bookings: {
            select: { id: true, status: true },
          },
        },
      });

      if (existing.mentorId !== principal.userId) {
        throw new ApiError("NOT_FOUND");
      }

      const hasActiveBooking = existing.bookings.some(
        (b) => b.status === "BOOKED" || b.status === "DONE",
      );
      if (hasActiveBooking) {
        throw new ApiError("SLOT_HAS_BOOKING");
      }

      if (existing.bookings.length > 0) {
        // Idempotent when already cancelled: avoid appending duplicate audit logs.
        if (!existing.isCancelled) {
          // FK mentor_bookings.slot_id is ON DELETE RESTRICT: preserve cancelled booking history.
          await tx.mentorSlot.update({
            where: { id: existing.id },
            data: { isCancelled: true },
          });
          await appendAuditLog(tx, {
            actorId: principal.userId,
            actorRole: "MENTOR",
            action: "MENTOR_SLOT_CANCELLED",
            targetType: "MENTOR_SLOT",
            targetId: existing.id,
            beforeData: { isCancelled: existing.isCancelled },
            afterData: { isCancelled: true },
            correlationId: toAuditCorrelationId(correlationId),
            createdAt: now,
          });
        }
        return "cancelled" as const;
      }

      await tx.mentorSlot.delete({
        where: { id: existing.id },
      });
      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: "MENTOR",
        action: "MENTOR_SLOT_DELETED",
        targetType: "MENTOR_SLOT",
        targetId: existing.id,
        beforeData: {
          competitionId: existing.competitionId,
          roundId: existing.roundId,
          startsAt: existing.startsAt.toISOString(),
          endsAt: existing.endsAt.toISOString(),
          location: existing.meetingLink,
        },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });
      return "deleted" as const;
    });

    return new Response(null, {
      status: 204,
      headers: {
        "cache-control": "private, no-store",
        "x-mentor-slot-action": action,
      },
    });
  };
}

export function createListMentorBookingsHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof listMentorBookingsEndpoint> {
  return async ({ request, query }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());

    let competitionIds: string[];
    if (query.competitionId !== undefined) {
      const allowed = await hasActiveMentorGrant(prisma, principal.userId, query.competitionId);
      if (!allowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Bạn chưa chấp nhận lời mời làm Cố vấn cho cuộc thi này.",
        });
      }
      competitionIds = [query.competitionId];
    } else {
      competitionIds = await listActiveMentorCompetitionIds(prisma, principal.userId);
    }

    if (competitionIds.length === 0) {
      return Response.json([], { headers: { "cache-control": "private, no-store" } });
    }

    const bookings = await prisma.mentorBooking.findMany({
      where: {
        ...(query.status ? { status: query.status } : {}),
        slot: {
          mentorId: principal.userId,
          competitionId: { in: competitionIds },
        },
      },
      orderBy: [{ slot: { startsAt: "asc" } }, { createdAt: "asc" }],
      include: bookingInclude,
    });

    return Response.json(bookings.map(serializeBooking), {
      headers: { "cache-control": "private, no-store" },
    });
  };
}

export function createGetMentorBookingSubmissionDraftHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof getMentorBookingSubmissionDraftEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const principal = await deps.principal(prisma, request, deps.now());

    const booking = await prisma.mentorBooking.findUnique({
      where: { id: params.bookingId },
      include: {
        ...bookingInclude,
        slot: {
          select: {
            mentorId: true,
            competitionId: true,
            startsAt: true,
            endsAt: true,
            meetingLink: true,
            competition: { select: { title: true } },
          },
        },
      },
    });

    if (booking === null || booking.slot.mentorId !== principal.userId) {
      throw new ApiError("NOT_FOUND");
    }

    const allowed = await hasActiveMentorGrant(
      prisma,
      principal.userId,
      booking.slot.competitionId,
    );
    if (!allowed) {
      throw new ApiError("FORBIDDEN", {
        message: "Quyền Cố vấn của bạn tại cuộc thi này không còn hiệu lực.",
      });
    }

    if (booking.status !== "BOOKED" && booking.status !== "DONE") {
      throw new ApiError("NOT_FOUND", {
        message: "Lịch hẹn đã bị hủy nên không thể xem hồ sơ đội.",
      });
    }

    const submission = await prisma.submission.findUnique({
      where: {
        teamId_roundId: {
          teamId: booking.teamId,
          roundId: booking.roundId,
        },
      },
      include: {
        links: {
          orderBy: { fieldKey: "asc" },
          select: {
            fieldKey: true,
            url: true,
            checkStatus: true,
          },
        },
        files: {
          where: { removedAt: null },
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            originalName: true,
            mimeType: true,
            sizeBytes: true,
            scanStatus: true,
          },
        },
      },
    });

    let currentDraftVersion: { versionNo: number; content: unknown } | null = null;
    if (submission && submission.currentVersionNo > 0) {
      currentDraftVersion = await prisma.submissionVersion.findUnique({
        where: {
          submissionId_versionNo: {
            submissionId: submission.id,
            versionNo: submission.currentVersionNo,
          },
        },
        select: { versionNo: true, content: true },
      });
    }

    let officialContent: unknown = null;
    if (submission && submission.submittedVersionNo !== null) {
      const officialVersion = await prisma.submissionVersion.findUnique({
        where: {
          submissionId_versionNo: {
            submissionId: submission.id,
            versionNo: submission.submittedVersionNo,
          },
        },
        select: { content: true },
      });
      officialContent = officialVersion?.content ?? null;
    }

    const draftPayload = extractDraftPayloadFromVersionContent(currentDraftVersion?.content);
    const dbLinksByKey = new Map(
      (submission?.links ?? []).map((link) => [
        link.fieldKey,
        { fieldKey: link.fieldKey, url: link.url, checkStatus: link.checkStatus },
      ]),
    );
    const mergedLinks =
      dbLinksByKey.size > 0
        ? [...dbLinksByKey.values()]
        : draftPayload.links.map((link) => ({
            fieldKey: link.fieldKey,
            url: link.url,
            checkStatus: null,
          }));

    return Response.json(
      {
        booking: serializeBooking(booking),
        submission: submission
          ? {
              id: submission.id,
              status: submission.status,
              currentVersionNo: submission.currentVersionNo,
              submittedVersionNo: submission.submittedVersionNo,
              updatedAt: submission.updatedAt.toISOString(),
              fields: draftPayload.fields,
              links: mergedLinks,
              files: submission.files.map((file) => {
                const canDownload =
                  file.scanStatus === "CLEAN" &&
                  submission.submittedVersionNo !== null &&
                  isOfficialSnapshotFile(officialContent, file.id);
                return {
                  id: file.id,
                  originalName: file.originalName,
                  mimeType: file.mimeType,
                  sizeBytes: Number(file.sizeBytes),
                  scanStatus: file.scanStatus as "PENDING" | "CLEAN" | "INFECTED",
                  downloadUrl: canDownload
                    ? `/api/v1/submissions/${submission.id}/files/${file.id}`
                    : null,
                };
              }),
            }
          : null,
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}

export function createCreateMentorFeedbackHandler(
  deps: MentoringHandlersDeps,
): ApiHandler<typeof createMentorFeedbackEndpoint> {
  return async ({ request, params, body, correlationId }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const principal = await deps.principal(prisma, request, now);

    const created = await prisma.$transaction(async (tx) => {
      const scope = await tx.mentorBooking.findUnique({
        where: { id: params.bookingId },
        select: {
          slot: { select: { mentorId: true, competitionId: true } },
        },
      });
      if (scope === null || scope.slot.mentorId !== principal.userId) {
        throw new ApiError("NOT_FOUND");
      }

      // Lock competition first, then verify live mentor grant, then lock booking row.
      await lockJudgingCompetition(tx, scope.slot.competitionId);

      const allowed = await hasActiveMentorGrant(tx, principal.userId, scope.slot.competitionId);
      if (!allowed) {
        throw new ApiError("FORBIDDEN", {
          message: "Quyền Cố vấn của bạn tại cuộc thi này không còn hiệu lực.",
        });
      }

      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM mentor_bookings WHERE id = ${params.bookingId}::uuid FOR UPDATE
      `;
      if (locked.length !== 1) throw new ApiError("NOT_FOUND");

      const booking = await tx.mentorBooking.findUniqueOrThrow({
        where: { id: params.bookingId },
        include: {
          slot: { select: { mentorId: true, competitionId: true } },
          feedback: { select: { id: true } },
        },
      });

      if (booking.slot.mentorId !== principal.userId) {
        throw new ApiError("NOT_FOUND");
      }

      if (booking.feedback !== null) {
        throw new ApiError("CONFLICT", {
          message: "Lịch hẹn này đã có ghi chú góp ý.",
          hint: "Mỗi lịch hẹn cố vấn chỉ lưu một ghi chú góp ý.",
        });
      }

      if (booking.status !== "BOOKED") {
        throw new ApiError("CONFLICT", {
          message: "Chỉ có thể ghi ghi chú góp ý cho lịch hẹn đang ở trạng thái Đã đặt.",
          hint: "Kiểm tra lại trạng thái lịch hẹn trước khi gửi góp ý.",
        });
      }

      const feedback = await tx.mentorFeedback.create({
        data: {
          bookingId: booking.id,
          mentorId: principal.userId,
          teamId: booking.teamId,
          content: body.content,
        },
      });

      await tx.mentorBooking.update({
        where: { id: booking.id },
        data: { status: "DONE" },
      });

      await appendAuditLog(tx, {
        actorId: principal.userId,
        actorRole: "MENTOR",
        action: "MENTOR_FEEDBACK_CREATED",
        targetType: "MENTOR_FEEDBACK",
        targetId: feedback.id,
        afterData: {
          bookingId: booking.id,
          teamId: booking.teamId,
          bookingStatus: "DONE",
        },
        correlationId: toAuditCorrelationId(correlationId),
        createdAt: now,
      });

      return {
        id: feedback.id,
        bookingId: feedback.bookingId,
        mentorId: feedback.mentorId,
        teamId: feedback.teamId,
        content: feedback.content,
        bookingStatus: "DONE" as const,
        createdAt: feedback.createdAt.toISOString(),
        updatedAt: feedback.updatedAt.toISOString(),
      };
    });

    return Response.json(created, {
      status: 201,
      headers: { "cache-control": "private, no-store" },
    });
  };
}
