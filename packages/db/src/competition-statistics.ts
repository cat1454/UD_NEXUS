// Thống kê cuộc thi theo năm, đơn vị tổ chức hoặc trường tham gia (N11, API-201, API-202, T-427).
// Dòng tổng và các dòng nhóm lấy trong cùng một truy vấn GROUPING SETS trên cùng tập dữ liệu, nên đội
// liên trường có mặt ở từng trường nhưng chỉ tính một lần trong tổng.
import type { PrismaClient } from "./generated/prisma/client";
import { Prisma } from "./generated/prisma/client";

export type CompetitionStatisticsGroupBy = "YEAR" | "UNIT" | "UNIVERSITY";

export interface CompetitionStatisticsFilter {
  /** Đơn vị người gọi được xem; `null` là toàn hệ thống. */
  readonly scopeUnitIds: readonly string[] | null;
  readonly groupBy: CompetitionStatisticsGroupBy;
  readonly year?: number;
  readonly organizerUnitId?: string;
  readonly universityId?: string;
  readonly now: Date;
}

export interface CompetitionStatisticsCounts {
  readonly competitions: number;
  readonly teams: number;
  readonly students: number;
  readonly submissions: number;
  readonly submittedTeams: number;
  readonly awards: number;
}

export interface CompetitionStatisticsGroup extends CompetitionStatisticsCounts {
  /** Năm, UUID đơn vị hoặc UUID trường; `null` là cuộc thi chưa có lịch vòng 1. */
  readonly key: string | null;
}

export interface CompetitionStatistics {
  readonly total: CompetitionStatisticsCounts;
  readonly groups: readonly CompetitionStatisticsGroup[];
}

export interface CompetitionStatisticsOptions {
  readonly years: readonly number[];
  readonly units: readonly { readonly id: string; readonly name: string }[];
  readonly universities: readonly { readonly id: string; readonly name: string }[];
}

const EMPTY_COUNTS: CompetitionStatisticsCounts = {
  competitions: 0,
  teams: 0,
  students: 0,
  submissions: 0,
  submittedTeams: 0,
  awards: 0,
};

const GROUP_KEY_SQL: Readonly<Record<CompetitionStatisticsGroupBy, Prisma.Sql>> = {
  YEAR: Prisma.sql`f.year::text`,
  UNIT: Prisma.sql`f.unit_id::text`,
  UNIVERSITY: Prisma.sql`f.university_id::text`,
};

const uuidList = (ids: readonly string[]) =>
  Prisma.sql`ARRAY[${Prisma.join(ids.map((id) => Prisma.sql`${id}`))}]::uuid[]`;

/** Cuộc thi không phải DRAFT trong phạm vi được xem; năm tính theo ngày mở vòng 1 ở GMT+7. */
function competitionsSql(scopeUnitIds: readonly string[] | null): Prisma.Sql {
  const scope =
    scopeUnitIds === null
      ? Prisma.empty
      : Prisma.sql`AND c.organizer_unit_id = ANY(${uuidList(scopeUnitIds)})`;
  return Prisma.sql`
    SELECT c.id, c.organizer_unit_id AS unit_id,
      EXTRACT(YEAR FROM r.opens_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::int AS year
    FROM competitions c
    LEFT JOIN rounds r ON r.competition_id = c.id AND r.seq = 1
    WHERE c.status <> 'DRAFT' ${scope}`;
}

/** Thành viên đang ở trong đội chưa rút, không lấy đội lập từ phiên ghép đội thử. */
const TEAMS_SQL = Prisma.sql`
  SELECT t.id, t.competition_id
  FROM teams t
  LEFT JOIN drop_rooms dr ON dr.id = t.created_from_room_id
  LEFT JOIN drop_sessions ds ON ds.id = dr.session_id
  WHERE t.status <> 'WITHDRAWN' AND COALESCE(ds.is_trial, false) = false`;

const MEMBERS_SQL = Prisma.sql`
  SELECT tm.team_id, tm.user_id, tm.university_id
  FROM team_members tm
  JOIN users u ON u.id = tm.user_id AND u.account_status = 'ACTIVE'
  WHERE tm.left_at IS NULL`;

export async function getCompetitionStatistics(
  prisma: PrismaClient,
  filter: CompetitionStatisticsFilter,
): Promise<CompetitionStatistics> {
  if (filter.scopeUnitIds?.length === 0) return { total: EMPTY_COUNTS, groups: [] };
  const conditions = [Prisma.sql`true`];
  if (filter.year !== undefined) conditions.push(Prisma.sql`c.year = ${filter.year}::int`);
  if (filter.organizerUnitId !== undefined) {
    conditions.push(Prisma.sql`c.unit_id = ${filter.organizerUnitId}::uuid`);
  }
  if (filter.universityId !== undefined) {
    conditions.push(Prisma.sql`m.university_id = ${filter.universityId}::uuid`);
  }
  const key = GROUP_KEY_SQL[filter.groupBy];
  const rows = await prisma.$queryRaw<
    (CompetitionStatisticsCounts & { key: string | null; isTotal: boolean })[]
  >`
    WITH scoped AS (${competitionsSql(filter.scopeUnitIds)}),
    team AS (${TEAMS_SQL}),
    member AS (${MEMBERS_SQL}),
    award_round AS (
      SELECT DISTINCT ON (r.competition_id) r.competition_id, r.id
      FROM rounds r
      WHERE r.results_published_at <= ${filter.now}
        AND EXISTS (
          SELECT 1 FROM competition_results cr
          WHERE cr.round_id = r.id AND cr.status = 'PUBLISHED' AND cr.outcome = 'AWARDED'
        )
      ORDER BY r.competition_id, r.results_published_at DESC, r.id DESC
    ),
    facts AS (
      SELECT c.id AS competition_id, c.unit_id, c.year, t.id AS team_id, m.user_id, m.university_id,
        s.id AS submission_id, s.team_id AS submitted_team_id, cr.id AS award_id
      FROM scoped c
      LEFT JOIN team t ON t.competition_id = c.id
      LEFT JOIN member m ON m.team_id = t.id
      LEFT JOIN submissions s ON s.team_id = t.id AND s.submitted_at IS NOT NULL
      LEFT JOIN award_round ar ON ar.competition_id = c.id
      LEFT JOIN competition_results cr ON cr.round_id = ar.id AND cr.team_id = t.id
        AND cr.status = 'PUBLISHED' AND cr.outcome = 'AWARDED'
      WHERE ${Prisma.join(conditions, " AND ")}
    )
    SELECT ${key} AS key, GROUPING(${key}) = 1 AS "isTotal",
      count(DISTINCT f.competition_id)::int AS competitions,
      count(DISTINCT f.team_id)::int AS teams,
      count(DISTINCT f.user_id)::int AS students,
      count(DISTINCT f.submission_id)::int AS submissions,
      count(DISTINCT f.submitted_team_id)::int AS "submittedTeams",
      count(DISTINCT f.award_id)::int AS awards
    FROM facts f
    GROUP BY GROUPING SETS ((${key}), ())`;
  const counts = ({ key: _key, isTotal: _isTotal, ...rest }: (typeof rows)[number]) => rest;
  const total = rows.find((row) => row.isTotal);
  return {
    total: total === undefined ? EMPTY_COUNTS : counts(total),
    groups: rows
      // Cuộc thi chưa có đội không thuộc trường nào: chỉ nằm trong dòng tổng.
      .filter((row) => !row.isTotal && !(filter.groupBy === "UNIVERSITY" && row.key === null))
      .map((row) => ({ key: row.key, ...counts(row) })),
  };
}

/** Lựa chọn cho bộ lọc, chỉ gồm giá trị có dữ liệu trong phạm vi được xem. */
export async function getCompetitionStatisticsOptions(
  prisma: PrismaClient,
  scopeUnitIds: readonly string[] | null,
): Promise<CompetitionStatisticsOptions> {
  if (scopeUnitIds?.length === 0) return { years: [], units: [], universities: [] };
  const scoped = competitionsSql(scopeUnitIds);
  const [years, units, universities] = await Promise.all([
    prisma.$queryRaw<{ year: number }[]>`
      SELECT DISTINCT c.year FROM (${scoped}) c WHERE c.year IS NOT NULL ORDER BY c.year DESC`,
    prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT u.id::text AS id, u.name FROM organizer_units u
      WHERE u.id IN (SELECT c.unit_id FROM (${scoped}) c)`,
    prisma.$queryRaw<{ id: string; name: string }[]>`
      SELECT un.id::text AS id, un.name FROM universities un
      WHERE un.id IN (
        SELECT m.university_id FROM (${scoped}) c
        JOIN (${TEAMS_SQL}) t ON t.competition_id = c.id
        JOIN (${MEMBERS_SQL}) m ON m.team_id = t.id
      )`,
  ]);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");
  return {
    years: years.map(({ year }) => year),
    units: [...units].sort(byName),
    universities: [...universities].sort(byName),
  };
}
