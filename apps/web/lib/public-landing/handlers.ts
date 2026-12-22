// Bộ xử lý API-177 và API-178 (#359). Không đọc phiên; mọi trường đọc ra đều chọn tường minh, không bao
// giờ chạm averageScore, internalRank hay thông tin cá nhân. Phạm vi cuộc thi và vòng giống API-19.
import {
  COMPETITION_RESULT_MEDALS,
  RATE_LIMIT_RULES,
  type CompetitionResultMedal,
} from "@ud-nexus/core";
import { Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { PUBLIC_COMPETITION_STATUSES } from "@/lib/competitions/endpoints";
import { withIpRateLimit, type RateLimitDeps } from "@/lib/security/rate-limit";

import type { publicStatsEndpoint, recentPublicResultsEndpoint } from "./endpoints";

export interface PublicLandingDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
  readonly rateLimit: RateLimitDeps;
}

/** Không cache: công bố hay thu hồi kết quả hiện ngay, không cần xóa cache. */
const NO_STORE = { "cache-control": "no-store" } as const;

const MEDAL_ORDER = new Map<string, number>(COMPETITION_RESULT_MEDALS.map((m, i) => [m, i]));

function isMedal(value: string | null): value is CompetitionResultMedal {
  return value !== null && MEDAL_ORDER.has(value);
}

interface RoundRow {
  roundId: string;
  competitionId: string;
  publishedAt: Date;
}

/** Vòng gần nhất đã công bố có đội AWARDED của mỗi cuộc thi công khai, mới nhất trước, đủ `limit`. */
function latestAwardedRounds(prisma: PrismaClient, now: Date, limit: number) {
  return prisma.$queryRaw<RoundRow[]>`
    SELECT latest.round_id::text AS "roundId", latest.competition_id::text AS "competitionId",
      latest.published_at AS "publishedAt"
    FROM (
      SELECT DISTINCT ON (r.competition_id) r.id AS round_id, r.competition_id,
        r.results_published_at AS published_at
      FROM rounds r
      JOIN competitions c ON c.id = r.competition_id
      WHERE c.status IN (${Prisma.join([...PUBLIC_COMPETITION_STATUSES])})
        AND r.results_published_at IS NOT NULL
        AND r.results_published_at <= ${now}
        AND EXISTS (
          SELECT 1 FROM competition_results cr
          WHERE cr.round_id = r.id AND cr.status = 'PUBLISHED' AND cr.outcome = 'AWARDED'
        )
      ORDER BY r.competition_id, r.results_published_at DESC, r.id DESC
    ) latest
    ORDER BY latest.published_at DESC, latest.competition_id DESC
    LIMIT ${limit}`;
}

export function createRecentPublicResultsHandler(
  deps: PublicLandingDeps,
): ApiHandler<typeof recentPublicResultsEndpoint> {
  return withIpRateLimit(
    RATE_LIMIT_RULES.publicLanding,
    async ({ query }) => {
      const prisma = deps.prisma();
      const rounds = await latestAwardedRounds(prisma, deps.now(), query.limit);
      if (rounds.length === 0) return Response.json({ data: [] }, { headers: NO_STORE });

      const [competitions, results] = await Promise.all([
        prisma.competition.findMany({
          where: { id: { in: rounds.map((r) => r.competitionId) } },
          select: { id: true, slug: true, title: true },
        }),
        prisma.competitionResult.findMany({
          where: {
            roundId: { in: rounds.map((r) => r.roundId) },
            status: "PUBLISHED",
            outcome: "AWARDED",
          },
          select: {
            roundId: true,
            awardTitle: true,
            medal: true,
            team: {
              select: {
                name: true,
                members: {
                  where: { leftAt: null },
                  select: { university: { select: { code: true } } },
                },
              },
            },
          },
        }),
      ]);
      const byId = new Map(competitions.map((c) => [c.id, c]));
      const data = rounds.flatMap((round) => {
        const competition = byId.get(round.competitionId);
        if (competition === undefined) return [];
        const winners = results
          .filter((row) => row.roundId === round.roundId)
          .map((row) => ({
            // Đội AWARDED luôn có tên giải (API-102); dữ liệu cũ thiếu thì dùng nhãn chung.
            awardTitle: row.awardTitle ?? "Đạt giải",
            medal: isMedal(row.medal) ? row.medal : null,
            teamName: row.team.name,
            logoUrl: null,
            universities: [...new Set(row.team.members.map((m) => m.university.code))].sort(),
          }))
          .sort(
            (a, b) =>
              (a.medal === null ? 9 : MEDAL_ORDER.get(a.medal)!) -
                (b.medal === null ? 9 : MEDAL_ORDER.get(b.medal)!) ||
              a.teamName.localeCompare(b.teamName, "vi"),
          );
        return [
          {
            competition: { slug: competition.slug, title: competition.title },
            publishedAt: round.publishedAt.toISOString(),
            winners,
          },
        ];
      });
      return Response.json({ data }, { headers: NO_STORE });
    },
    deps.rateLimit,
  );
}

interface StatsRow {
  openCompetitions: number;
  teams: number;
  students: number;
  universities: number;
}

export function createPublicStatsHandler(
  deps: PublicLandingDeps,
): ApiHandler<typeof publicStatsEndpoint> {
  return withIpRateLimit(
    RATE_LIMIT_RULES.publicLanding,
    async () => {
      const prisma = deps.prisma();
      const now = deps.now();
      const statuses = Prisma.join([...PUBLIC_COMPETITION_STATUSES]);
      const [row] = await prisma.$queryRaw<StatsRow[]>`
        WITH counted_teams AS (
          SELECT t.id FROM teams t
          JOIN competitions c ON c.id = t.competition_id
          LEFT JOIN drop_rooms dr ON dr.id = t.created_from_room_id
          LEFT JOIN drop_sessions ds ON ds.id = dr.session_id
          WHERE c.status IN (${statuses}) AND t.status <> 'WITHDRAWN'
            AND COALESCE(ds.is_trial, false) = false
        ), counted_members AS (
          SELECT DISTINCT tm.user_id, tm.university_id FROM team_members tm
          JOIN counted_teams ct ON ct.id = tm.team_id
          JOIN users u ON u.id = tm.user_id
          WHERE tm.left_at IS NULL AND u.account_status = 'ACTIVE'
        )
        SELECT
          (SELECT count(*)::int FROM competitions
            WHERE status = 'PUBLISHED' AND registration_deadline > ${now}) AS "openCompetitions",
          (SELECT count(*)::int FROM counted_teams) AS teams,
          (SELECT count(DISTINCT user_id)::int FROM counted_members) AS students,
          (SELECT count(DISTINCT university_id)::int FROM counted_members) AS universities`;
      return Response.json({ data: row }, { headers: NO_STORE });
    },
    deps.rateLimit,
  );
}
