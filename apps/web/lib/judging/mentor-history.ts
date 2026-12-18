import type { PrismaClient } from "@ud-nexus/db";

type MentorBookingReader = Pick<PrismaClient, "mentorBooking">;

/** Reads the full COI-relevant mentor history; missing storage/errors propagate (fail closed). */
export async function getJudgeMentorHistoryStatuses(
  db: MentorBookingReader,
  input: { competitionId: string; judgeId: string; teamId: string },
): Promise<string[]> {
  const bookings = await db.mentorBooking.findMany({
    where: {
      teamId: input.teamId,
      status: { in: ["BOOKED", "DONE"] },
      slot: { competitionId: input.competitionId, mentorId: input.judgeId },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { status: true },
  });

  return bookings.map((booking) => booking.status);
}
