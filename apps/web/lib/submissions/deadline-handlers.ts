// Hạn nộp bài của đội cho cột Hạn chót trên Bảng tin (API-174, T-368).
import { submissionDeadlineState } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import { apiRoute } from "@/lib/api/route";
import {
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
} from "@/lib/competitions/appearance";
import { competitionBannerUrl } from "@/lib/competitions/banner-url";
import { requireSession } from "@/lib/auth/guard";

import { listMySubmissionDeadlinesEndpoint } from "./deadline-endpoints";

/**
 * Bốn truy vấn cố định, không phụ thuộc số đội: đội đang tham gia → vòng mở còn hạn → kết quả vòng trước
 * (điều kiện dự vòng từ vòng 2, B02, QT10) → hồ sơ của đội ở các vòng đó.
 */
export function submissionDeadlineRoutes(
  getDb: () => PrismaClient,
  clock: () => Date = () => new Date(),
) {
  return apiRoute(listMySubmissionDeadlinesEndpoint, async ({ request, query: { limit } }) => {
    const db = getDb();
    const now = clock();
    const { user } = await requireSession(db, request, now);
    const memberships = await db.teamMember.findMany({
      where: {
        userId: user.id,
        leftAt: null,
        team: { status: { not: "WITHDRAWN" }, competition: { status: "PUBLISHED" } },
      },
      select: {
        team: {
          select: {
            id: true,
            name: true,
            competitionId: true,
            competition: {
              select: {
                slug: true,
                title: true,
                bannerFileKey: true,
                ...COMPETITION_APPEARANCE_SELECT,
              },
            },
          },
        },
      },
    });
    if (memberships.length === 0) return Response.json({ data: [] });
    const teamByCompetition = new Map(memberships.map(({ team }) => [team.competitionId, team]));
    const rounds = await db.round.findMany({
      where: {
        competitionId: { in: [...teamByCompetition.keys()] },
        status: "OPEN",
        submissionDeadline: { gt: now },
      },
      orderBy: [{ submissionDeadline: "asc" }, { id: "asc" }],
      select: { id: true, competitionId: true, seq: true, name: true, submissionDeadline: true },
    });
    const teamIds = memberships.map(({ team }) => team.id);
    const laterRounds = rounds.filter((round) => round.seq > 1);
    const advanced =
      laterRounds.length === 0
        ? []
        : await db.competitionResult.findMany({
            where: {
              teamId: { in: teamIds },
              status: "PUBLISHED",
              outcome: "ADVANCED",
              OR: laterRounds.map((round) => ({
                competitionId: round.competitionId,
                round: { seq: round.seq - 1 },
              })),
            },
            select: { teamId: true, competitionId: true },
          });
    const advancedKeys = new Set(advanced.map((r) => `${r.teamId}:${r.competitionId}`));
    const eligible = rounds
      .filter((round) => {
        const team = teamByCompetition.get(round.competitionId)!;
        return round.seq <= 1 || advancedKeys.has(`${team.id}:${round.competitionId}`);
      })
      .slice(0, limit);
    const submissions =
      eligible.length === 0
        ? []
        : await db.submission.findMany({
            where: { teamId: { in: teamIds }, roundId: { in: eligible.map((r) => r.id) } },
            select: { teamId: true, roundId: true, status: true },
          });
    const statusByKey = new Map(submissions.map((s) => [`${s.teamId}:${s.roundId}`, s.status]));
    return Response.json({
      data: eligible.map((round) => {
        const team = teamByCompetition.get(round.competitionId)!;
        return {
          teamId: team.id,
          teamName: team.name,
          competitionId: round.competitionId,
          competitionTitle: team.competition.title,
          competitionBannerUrl: competitionBannerUrl(
            team.competition.slug,
            team.competition.bannerFileKey,
          ),
          competitionAppearance: competitionAppearance(team.competition),
          roundId: round.id,
          roundName: round.name,
          submissionDeadline: round.submissionDeadline.toISOString(),
          state: submissionDeadlineState(statusByKey.get(`${team.id}:${round.id}`) ?? null),
        };
      }),
    });
  });
}
