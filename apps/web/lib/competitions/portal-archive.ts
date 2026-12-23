// Số liệu và giải đã công bố của cuộc thi đã tổ chức (API-16, G01, QT4, T-421). Chỉ chọn trường công
// khai, không chạm điểm, thứ hạng nội bộ hay thông tin cá nhân. Cách đếm giống API-178.
import { COMPETITION_RESULT_MEDALS, type CompetitionResultMedal } from "@ud-nexus/core";
import { Prisma, type PrismaClient } from "@ud-nexus/db";

import type { CompetitionArchive } from "./endpoints";

interface CountRow {
  competitionId: string;
  teams: number;
  students: number;
  universities: number;
}

export async function loadCompetitionArchives(
  prisma: PrismaClient,
  competitionIds: readonly string[],
  now: Date,
): Promise<ReadonlyMap<string, CompetitionArchive>> {
  if (competitionIds.length === 0) return new Map();
  const [counts, awards] = await Promise.all([
    countParticipants(prisma, competitionIds),
    loadPublishedAwards(prisma, competitionIds, now),
  ]);
  const countById = new Map(counts.map((row) => [row.competitionId, row]));
  return new Map(
    competitionIds.map((id) => {
      const row = countById.get(id);
      return [
        id,
        {
          teams: row?.teams ?? 0,
          students: row?.students ?? 0,
          universities: row?.universities ?? 0,
          awards: awards.get(id) ?? [],
        },
      ];
    }),
  );
}

function countParticipants(prisma: PrismaClient, competitionIds: readonly string[]) {
  return prisma.$queryRaw<CountRow[]>`
    SELECT t.competition_id::text AS "competitionId",
      count(DISTINCT t.id)::int AS teams,
      count(DISTINCT u.id)::int AS students,
      count(DISTINCT tm.university_id) FILTER (WHERE u.id IS NOT NULL)::int AS universities
    FROM teams t
    LEFT JOIN drop_rooms dr ON dr.id = t.created_from_room_id
    LEFT JOIN drop_sessions ds ON ds.id = dr.session_id
    LEFT JOIN team_members tm ON tm.team_id = t.id AND tm.left_at IS NULL
    LEFT JOIN users u ON u.id = tm.user_id AND u.account_status = 'ACTIVE'
    WHERE t.competition_id IN (${Prisma.join(competitionIds.map((id) => Prisma.sql`${id}::uuid`))})
      AND t.status <> 'WITHDRAWN'
      AND COALESCE(ds.is_trial, false) = false
    GROUP BY t.competition_id`;
}

/** Giải của vòng trao giải công bố gần nhất trong mỗi cuộc thi, giống bảng kết quả trang chủ. */
async function loadPublishedAwards(
  prisma: PrismaClient,
  competitionIds: readonly string[],
  now: Date,
): Promise<ReadonlyMap<string, CompetitionArchive["awards"]>> {
  const rows = await prisma.competitionResult.findMany({
    where: {
      competitionId: { in: [...competitionIds] },
      status: "PUBLISHED",
      outcome: "AWARDED",
      round: { resultsPublishedAt: { lte: now } },
    },
    orderBy: [{ round: { resultsPublishedAt: "desc" } }, { roundId: "desc" }],
    select: {
      competitionId: true,
      roundId: true,
      awardTitle: true,
      medal: true,
      team: { select: { name: true } },
    },
  });
  const latestRound = new Map<string, string>();
  for (const { competitionId, roundId } of rows) {
    if (!latestRound.has(competitionId)) latestRound.set(competitionId, roundId);
  }
  const awards = new Map<string, CompetitionArchive["awards"]>();
  for (const id of competitionIds) {
    awards.set(
      id,
      rows
        .filter((row) => row.competitionId === id && row.roundId === latestRound.get(id))
        .map((row) => ({
          awardTitle: row.awardTitle ?? "Đạt giải",
          medal: toMedal(row.medal),
          teamName: row.team.name,
        }))
        .sort(
          (a, b) =>
            medalOrder(a.medal) - medalOrder(b.medal) || a.teamName.localeCompare(b.teamName, "vi"),
        ),
    );
  }
  return awards;
}

const toMedal = (value: string | null) =>
  COMPETITION_RESULT_MEDALS.find((m) => m === value) ?? null;

const medalOrder = (medal: CompetitionResultMedal | null) =>
  medal === null ? COMPETITION_RESULT_MEDALS.length : COMPETITION_RESULT_MEDALS.indexOf(medal);
