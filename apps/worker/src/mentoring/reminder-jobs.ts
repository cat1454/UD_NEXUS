// Nhắc lịch cố vấn trước giờ hẹn (U09, T-094). Quét từ CSDL thay vì hẹn job riêng cho từng lịch, nên
// lịch bị hủy hay đổi giờ không để lại job cũ. Chạy lặp an toàn nhờ khóa chống trùng của Outbox.
import { MENTOR_REMINDER_LEAD_MS, buildMentorReminderEvents } from "@ud-nexus/core";
import { enqueueEvent, type PrismaClient } from "@ud-nexus/db";
import { z } from "zod";

import { defineJob, type JobDefinition } from "../job-registry";
import type { Logger } from "../logger";

export const MENTOR_REMINDER_JOB = "mentor-booking-reminder";
export const MENTOR_REMINDER_EVERY_MS = 60_000;

export interface MentorReminderDeps {
  readonly prisma: () => PrismaClient;
  readonly logger: Logger;
  readonly now?: () => Date;
}

export function createMentorReminderJobs(deps: MentorReminderDeps) {
  const now = deps.now ?? (() => new Date());

  async function remind(bookingId: string, at: Date): Promise<boolean> {
    return deps.prisma().$transaction(async (tx) => {
      // Khóa lịch để không nhắc một buổi đang được hủy.
      await tx.$queryRaw`SELECT id FROM mentor_bookings WHERE id = ${bookingId}::uuid FOR UPDATE`;
      const booking = await tx.mentorBooking.findUniqueOrThrow({
        where: { id: bookingId },
        select: {
          status: true,
          createdAt: true,
          slot: { select: { mentorId: true, startsAt: true } },
          team: {
            select: {
              id: true,
              name: true,
              members: { where: { leftAt: null }, select: { userId: true } },
            },
          },
        },
      });
      const { slot, team } = booking;
      const remindAt = slot.startsAt.getTime() - MENTOR_REMINDER_LEAD_MS;
      if (booking.status !== "BOOKED" || slot.startsAt <= at || at.getTime() < remindAt) {
        return false;
      }
      if (booking.createdAt.getTime() > remindAt) return false;

      const events = buildMentorReminderEvents({
        bookingId,
        teamId: team.id,
        teamName: team.name,
        mentorId: slot.mentorId,
        memberIds: team.members.map((member) => member.userId),
        startsAt: slot.startsAt,
      });
      const sent = await tx.outboxEvent.count({
        where: { idempotencyKey: { in: events.map((event) => event.idempotencyKey) } },
      });
      if (sent > 0) return false;
      for (const event of events) await enqueueEvent(tx, event);
      return true;
    });
  }

  /** Số buổi được nhắc ở lượt này. Một buổi lỗi không chặn các buổi còn lại. */
  async function sweep(): Promise<number> {
    const at = now();
    const due = await deps.prisma().mentorBooking.findMany({
      where: {
        status: "BOOKED",
        team: { status: { not: "WITHDRAWN" } },
        slot: { startsAt: { gt: at, lte: new Date(at.getTime() + MENTOR_REMINDER_LEAD_MS) } },
      },
      select: { id: true },
    });
    let reminded = 0;
    for (const { id } of due) {
      try {
        if (await remind(id, at)) reminded += 1;
      } catch (error) {
        deps.logger.error(`[worker] Không nhắc được lịch cố vấn ${id}`, error);
      }
    }
    return reminded;
  }

  const reminderJob = defineJob({
    name: MENTOR_REMINDER_JOB,
    schema: z.object({}).loose(),
    handle: async () => {
      const reminded = await sweep();
      if (reminded > 0) deps.logger.info(`[worker] Đã nhắc ${reminded} buổi cố vấn`);
    },
  });

  const jobs: readonly JobDefinition<unknown>[] = [reminderJob];
  return { jobs, sweep };
}
