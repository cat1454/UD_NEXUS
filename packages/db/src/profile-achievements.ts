import type { PrismaClient } from "./client";

export interface ProfileAchievement {
  resultId: string;
  competitionId: string;
  competitionTitle: string;
  roundName: string;
  outcome: "AWARDED" | "ADVANCED";
  awardTitle: string | null;
  publishedAt: Date;
}

/** SC-06 hiển thị thành tích công khai theo tư cách thành viên tại lúc công bố. */
export function findProfileAchievements(db: Pick<PrismaClient, "$queryRaw">, userId: string) {
  return db.$queryRaw<
    ProfileAchievement[]
  >`SELECT r.id AS "resultId", r.competition_id AS "competitionId",
    c.title AS "competitionTitle", rd.name AS "roundName", r.outcome,
    r.award_title AS "awardTitle", r.published_at AS "publishedAt"
    FROM competition_results r
    JOIN competitions c ON c.id = r.competition_id
    JOIN rounds rd ON rd.id = r.round_id AND rd.competition_id = r.competition_id
    WHERE r.status = 'PUBLISHED' AND r.outcome IN ('AWARDED', 'ADVANCED')
      AND r.published_at IS NOT NULL AND EXISTS (
        SELECT 1 FROM team_members m
        WHERE m.team_id = r.team_id AND m.competition_id = r.competition_id
          AND m.user_id = ${userId}::uuid AND m.joined_at <= r.published_at
          AND (m.left_at IS NULL OR m.left_at > r.published_at)
      )
    ORDER BY r.published_at DESC, r.id DESC`;
}
