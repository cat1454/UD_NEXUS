import { ApiError } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

/**
 * Lock order for judging writes: competition -> organizer unit/member (if needed) ->
 * invitation -> assignment/score -> audit/outbox. API-81/96 already lock the competition first.
 * API-98/99, score and mentor writers must take this same competition lock BEFORE
 * checking eligibility/COI. The competition lock is coarser than judge/team and covers
 * empty declarations and faculty-wide declarations, including teams not assigned yet.
 */
export async function lockJudgingCompetition(tx: Prisma.TransactionClient, competitionId: string) {
  const rows = await tx.$queryRaw<{ id: string; organizer_unit_id: string }[]>`
    SELECT id, organizer_unit_id FROM competitions
    WHERE id = ${competitionId}::uuid FOR UPDATE
  `;
  const row = rows[0];
  if (!row) throw new ApiError("NOT_FOUND");
  return { id: row.id, organizerUnitId: row.organizer_unit_id };
}
