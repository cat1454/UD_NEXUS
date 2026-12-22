import { createTestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { expect, it, vi } from "vitest";

import { createMentorReminderJobs } from "./reminder-jobs";

const START = new Date("2026-12-24T10:00:00.000Z");
const MINUTE_MS = 60_000;
const before = (minutes: number) => new Date(START.getTime() - minutes * MINUTE_MS);

it("nhắc đội và Cố vấn đúng một lần trước 1 giờ, bỏ qua lịch hủy, đặt sát giờ và đội đã rút", async () => {
  const db = await createTestDatabase("it_t094_reminder");
  try {
    const { prisma } = db;
    const f = createTestFactories(prisma);
    const university = await f.university();
    const mentor = await f.user({ systemRole: "STAFF" });
    const unit = await f.organizerUnit({ contactUserId: mentor.id });
    const competition = await f.competition({ organizerUnitId: unit.id, createdById: mentor.id });
    const round = await prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng 1",
        opensAt: before(6000),
        submissionDeadline: new Date(START.getTime() + 6000 * MINUTE_MS),
        status: "OPEN",
      },
    });
    const booking = async (name: string, status: string, createdAt: Date, teamStatus?: string) => {
      const student = await f.user({ universityId: university.id });
      const team = await prisma.team.create({
        data: { competitionId: competition.id, name, source: "DIRECT", status: teamStatus },
      });
      await prisma.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId: student.id,
          universityId: university.id,
          role: "LEADER",
        },
      });
      const slot = await prisma.mentorSlot.create({
        data: {
          competitionId: competition.id,
          mentorId: mentor.id,
          startsAt: START,
          endsAt: new Date(START.getTime() + 60 * MINUTE_MS),
        },
      });
      await prisma.mentorBooking.create({
        data: {
          slotId: slot.id,
          teamId: team.id,
          roundId: round.id,
          status,
          bookedById: student.id,
          createdAt,
        },
      });
      return { studentId: student.id, teamId: team.id, slotId: slot.id };
    };
    const due = await booking("Đội đúng hẹn", "BOOKED", before(600));
    await booking("Đội đã hủy", "CANCELLED", before(600));
    await booking("Đội đặt sát giờ", "BOOKED", before(30));
    await booking("Đội đã rút", "BOOKED", before(600), "WITHDRAWN");

    let now = before(61);
    const error = vi.fn();
    const jobs = createMentorReminderJobs({
      prisma: () => prisma,
      now: () => now,
      logger: { info: vi.fn(), error },
    });
    expect(await jobs.sweep()).toBe(0);
    now = before(20);
    const counts = await Promise.all([jobs.sweep(), jobs.sweep()]);
    expect(counts.sort()).toEqual([0, 1]);
    expect(await jobs.sweep()).toBe(0);

    const events = await prisma.outboxEvent.findMany({
      select: { aggregateId: true, payload: true },
    });
    expect(events.map((event) => event.aggregateId)).toEqual([due.teamId, due.teamId]);
    expect(
      events.flatMap((event) => (event.payload as { recipientIds: string[] }).recipientIds).sort(),
    ).toEqual([due.studentId, mentor.id].sort());

    // Cố vấn dời giờ: nhắc lại theo giờ mới. Tới giờ thì thôi.
    await prisma.mentorSlot.update({
      where: { id: due.slotId },
      data: { startsAt: new Date(START.getTime() + 10 * MINUTE_MS) },
    });
    expect(await jobs.sweep()).toBe(1);
    now = new Date(START.getTime() + 10 * MINUTE_MS);
    expect(await jobs.sweep()).toBe(0);
    expect(error).not.toHaveBeenCalled();
  } finally {
    await db.drop();
  }
}, 120_000);
