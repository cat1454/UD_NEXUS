/**
 * Shared Prisma `where` filter for upcoming (not yet started) booked mentoring sessions.
 * Matches API-168/API-169 spec: "lịch BOOKED chưa diễn ra" (`starts_at > now`).
 */
export function upcomingMentorBookingWhere(
  competitionId: string,
  mentorId: string | readonly string[],
  now: Date,
) {
  return {
    status: "BOOKED" as const,
    slot: {
      competitionId,
      mentorId: typeof mentorId === "string" ? mentorId : { in: [...mentorId] },
      startsAt: { gt: now },
    },
  };
}
