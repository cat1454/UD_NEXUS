import type { PrismaClient } from "./generated/prisma/client";

export interface N11CountPair {
  readonly numerator: number;
  readonly denominator: number;
}

export interface N11UniversityRate extends N11CountPair {
  readonly universityId: string;
  readonly universityName: string;
}

export interface N11MetricSources {
  readonly dropToTeam: N11CountPair;
  readonly firstSubmitValid: N11CountPair;
  readonly reports: { readonly reportCount: number; readonly messageCount: number };
  readonly universities: readonly N11UniversityRate[];
  readonly firstSubmitLegacyUnknown: number;
  readonly firstSubmitUnobservable: number;
  readonly dropTeamsExcludedMissingSource: number;
}

export interface N11SetupSource {
  readonly createdAt: Date;
  readonly status: string;
  readonly firstPublishedAt: Date | null;
}

export interface N11SystemSources extends N11MetricSources {
  readonly teamsByPair: readonly {
    readonly universityIds: readonly [string, string];
    readonly teamCount: number;
  }[];
  readonly universitiesList: readonly {
    readonly universityId: string;
    readonly code: string;
    readonly name: string;
  }[];
  readonly setupCompetitions: readonly N11SetupSource[];
}

type CountRow = { numerator: string; denominator: string };

const asNumber = (value: string | bigint | number): number => Number(value);

function countPair(row: CountRow): N11CountPair {
  return { numerator: asNumber(row.numerator), denominator: asNumber(row.denominator) };
}

export async function getCompetitionN11Sources(
  prisma: PrismaClient,
  competitionId: string,
): Promise<N11MetricSources & { readonly setup: N11SetupSource | null }> {
  const [dropRows, submitRows, messageRows, universityRows, qualityRows, setupRows] =
    await Promise.all([
      prisma.$queryRaw<CountRow[]>`
        SELECT count(*) FILTER (WHERE r.outcome IN ('TEAM_FORMED', 'CANDIDATE_JOINED'))::text AS numerator,
               count(*)::text AS denominator
        FROM drop_rooms r
        JOIN drop_sessions s ON s.id = r.session_id
        WHERE s.competition_id = ${competitionId}::uuid
          AND s.is_trial = false AND r.closed_at IS NOT NULL`,
      prisma.$queryRaw<CountRow[]>`
        SELECT count(*) FILTER (WHERE s.first_review_verdict = 'OK')::text AS numerator,
               count(*)::text AS denominator
        FROM submissions s JOIN rounds r ON r.id = s.round_id
        WHERE r.competition_id = ${competitionId}::uuid
          AND s.first_review_snapshot_status = 'SNAPSHOTTED'`,
      prisma.$queryRaw<{ reportCount: string; messageCount: string }[]>`
        WITH message_targets AS (
          SELECT m.id, 'DROP_MESSAGE'::text AS target_type
          FROM drop_messages m
          JOIN drop_rooms r ON r.id = m.room_id
          JOIN drop_sessions s ON s.id = r.session_id
          WHERE s.competition_id = ${competitionId}::uuid AND s.is_trial = false AND m.kind = 'USER'
          UNION ALL
          SELECT m.id, 'SAVED_CONNECTION_MESSAGE'::text
          FROM saved_connection_messages m
          JOIN saved_connections c ON c.id = m.connection_id
          JOIN drop_rooms r ON r.id = c.room_id
          JOIN drop_sessions s ON s.id = r.session_id
          WHERE s.competition_id = ${competitionId}::uuid AND s.is_trial = false
        )
        SELECT count(DISTINCT (t.target_type, t.id))::text AS "messageCount",
               count(report.id)::text AS "reportCount"
        FROM message_targets t
        LEFT JOIN moderation_reports report
          ON report.target_type = t.target_type AND report.target_id = t.id`,
      prisma.$queryRaw<N11UniversityRate[]>`
        WITH eligible_teams AS (
          SELECT t.id
          FROM teams t
          WHERE t.competition_id = ${competitionId}::uuid
            AND NOT (t.source = 'DROP_SESSION' AND NOT EXISTS (
              SELECT 1 FROM drop_rooms source_room
              JOIN drop_sessions source_session ON source_session.id = source_room.session_id
              WHERE source_room.id = t.created_from_room_id AND source_session.is_trial = false
            ))
        ), team_schools AS (
          SELECT DISTINCT t.id AS team_id, u.id AS university_id, u.name AS university_name
          FROM eligible_teams t
          JOIN team_members tm ON tm.team_id = t.id AND tm.left_at IS NULL
          JOIN universities u ON u.id = tm.university_id
        ), cross_teams AS (
          SELECT team_id FROM team_schools GROUP BY team_id HAVING count(*) >= 2
        )
        SELECT ts.university_id AS "universityId", ts.university_name AS "universityName",
               count(DISTINCT ct.team_id)::text AS numerator,
               count(DISTINCT ts.team_id)::text AS denominator
        FROM team_schools ts
        LEFT JOIN cross_teams ct ON ct.team_id = ts.team_id
        GROUP BY ts.university_id, ts.university_name
        ORDER BY ts.university_name, ts.university_id`,
      prisma.$queryRaw<
        {
          firstSubmitLegacyUnknown: string;
          firstSubmitUnobservable: string;
          dropTeamsExcludedMissingSource: string;
        }[]
      >`
        SELECT
          (SELECT count(*) FROM submissions s JOIN rounds r ON r.id=s.round_id
            WHERE r.competition_id=${competitionId}::uuid
              AND s.first_review_snapshot_status='LEGACY_UNKNOWN')::text AS "firstSubmitLegacyUnknown",
          (SELECT count(*) FROM submissions s JOIN rounds r ON r.id=s.round_id
            WHERE r.competition_id=${competitionId}::uuid
              AND s.first_review_snapshot_status='UNOBSERVABLE')::text AS "firstSubmitUnobservable",
          (SELECT count(*) FROM teams t WHERE t.competition_id=${competitionId}::uuid
            AND t.source='DROP_SESSION' AND NOT EXISTS (
              SELECT 1 FROM drop_rooms r JOIN drop_sessions s ON s.id=r.session_id
              WHERE r.id=t.created_from_room_id AND s.is_trial=false
            ))::text AS "dropTeamsExcludedMissingSource"`,
      prisma.$queryRaw<N11SetupSource[]>`
        SELECT c.created_at AS "createdAt", c.status,
               (SELECT min(a.created_at) FROM audit_logs a
                WHERE a.target_type='COMPETITION' AND a.target_id=c.id
                  AND a.action='COMPETITION_PUBLISHED') AS "firstPublishedAt"
        FROM competitions c WHERE c.id=${competitionId}::uuid`,
    ]);

  const messages = messageRows[0] ?? { reportCount: "0", messageCount: "0" };
  const quality = qualityRows[0] ?? {
    firstSubmitLegacyUnknown: "0",
    firstSubmitUnobservable: "0",
    dropTeamsExcludedMissingSource: "0",
  };
  const setup = setupRows[0] ?? null;
  return {
    dropToTeam: countPair(dropRows[0] ?? { numerator: "0", denominator: "0" }),
    firstSubmitValid: countPair(submitRows[0] ?? { numerator: "0", denominator: "0" }),
    reports: {
      reportCount: asNumber(messages.reportCount),
      messageCount: asNumber(messages.messageCount),
    },
    universities: universityRows.map((row) => ({
      ...row,
      numerator: asNumber(row.numerator),
      denominator: asNumber(row.denominator),
    })),
    firstSubmitLegacyUnknown: asNumber(quality.firstSubmitLegacyUnknown),
    firstSubmitUnobservable: asNumber(quality.firstSubmitUnobservable),
    dropTeamsExcludedMissingSource: asNumber(quality.dropTeamsExcludedMissingSource),
    setup,
  };
}

export async function getSystemN11Sources(
  prisma: PrismaClient,
  from: Date | undefined,
  to: Date | undefined,
): Promise<N11SystemSources> {
  const [dropRows, submitRows, messageRows, universityRows, pairRows, qualityRows, setupRows] =
    await Promise.all([
      prisma.$queryRaw<CountRow[]>`
        SELECT count(*) FILTER (WHERE r.outcome IN ('TEAM_FORMED', 'CANDIDATE_JOINED'))::text AS numerator,
               count(*)::text AS denominator
        FROM drop_rooms r JOIN drop_sessions s ON s.id=r.session_id
        WHERE s.is_trial=false AND r.closed_at IS NOT NULL
          AND (${from ?? null}::timestamptz IS NULL OR r.closed_at >= ${from ?? null}::timestamptz)
          AND (${to ?? null}::timestamptz IS NULL OR r.closed_at <= ${to ?? null}::timestamptz)`,
      prisma.$queryRaw<CountRow[]>`
        SELECT count(*) FILTER (WHERE s.first_review_verdict='OK')::text AS numerator,
               count(*)::text AS denominator
        FROM submissions s
        WHERE s.first_review_snapshot_status='SNAPSHOTTED'
          AND (${from ?? null}::timestamptz IS NULL OR s.first_review_at >= ${from ?? null}::timestamptz)
          AND (${to ?? null}::timestamptz IS NULL OR s.first_review_at <= ${to ?? null}::timestamptz)`,
      prisma.$queryRaw<{ reportCount: string; messageCount: string }[]>`
        WITH message_targets AS (
          SELECT m.id, 'DROP_MESSAGE'::text AS target_type
          FROM drop_messages m JOIN drop_rooms r ON r.id=m.room_id
          JOIN drop_sessions s ON s.id=r.session_id
          WHERE m.kind='USER' AND s.is_trial=false
            AND (${from ?? null}::timestamptz IS NULL OR m.created_at >= ${from ?? null}::timestamptz)
            AND (${to ?? null}::timestamptz IS NULL OR m.created_at <= ${to ?? null}::timestamptz)
          UNION ALL
          SELECT m.id, 'SAVED_CONNECTION_MESSAGE'::text
          FROM saved_connection_messages m
          JOIN saved_connections c ON c.id=m.connection_id
          JOIN drop_rooms r ON r.id=c.room_id
          JOIN drop_sessions s ON s.id=r.session_id
          WHERE s.is_trial=false
            AND (${from ?? null}::timestamptz IS NULL OR m.created_at >= ${from ?? null}::timestamptz)
            AND (${to ?? null}::timestamptz IS NULL OR m.created_at <= ${to ?? null}::timestamptz)
        )
        SELECT count(DISTINCT (t.target_type, t.id))::text AS "messageCount",
               count(report.id)::text AS "reportCount"
        FROM message_targets t LEFT JOIN moderation_reports report
          ON report.target_type=t.target_type AND report.target_id=t.id`,
      prisma.$queryRaw<N11UniversityRate[]>`
        WITH eligible_teams AS (
          SELECT t.id FROM teams t
          WHERE (${from ?? null}::timestamptz IS NULL OR t.created_at >= ${from ?? null}::timestamptz)
            AND (${to ?? null}::timestamptz IS NULL OR t.created_at <= ${to ?? null}::timestamptz)
            AND NOT (t.source='DROP_SESSION' AND NOT EXISTS (
              SELECT 1 FROM drop_rooms r JOIN drop_sessions s ON s.id=r.session_id
              WHERE r.id=t.created_from_room_id AND s.is_trial=false
            ))
        ), team_schools AS (
          SELECT DISTINCT t.id AS team_id, u.id AS university_id, u.name AS university_name
          FROM eligible_teams t JOIN team_members tm ON tm.team_id=t.id AND tm.left_at IS NULL
          JOIN universities u ON u.id=tm.university_id
        ), cross_teams AS (
          SELECT team_id FROM team_schools GROUP BY team_id HAVING count(*) >= 2
        )
        SELECT ts.university_id AS "universityId", ts.university_name AS "universityName",
               count(DISTINCT ct.team_id)::text AS numerator,
               count(DISTINCT ts.team_id)::text AS denominator
        FROM team_schools ts LEFT JOIN cross_teams ct ON ct.team_id=ts.team_id
        GROUP BY ts.university_id, ts.university_name ORDER BY ts.university_name, ts.university_id`,
      prisma.$queryRaw<{ universityIds: [string, string]; teamCount: string }[]>`
        WITH eligible_teams AS (
          SELECT t.id FROM teams t
          WHERE (${from ?? null}::timestamptz IS NULL OR t.created_at >= ${from ?? null}::timestamptz)
            AND (${to ?? null}::timestamptz IS NULL OR t.created_at <= ${to ?? null}::timestamptz)
            AND NOT (t.source='DROP_SESSION' AND NOT EXISTS (
              SELECT 1 FROM drop_rooms r JOIN drop_sessions s ON s.id=r.session_id
              WHERE r.id=t.created_from_room_id AND s.is_trial=false
            ))
        ), team_schools AS (
          SELECT DISTINCT t.id AS team_id, tm.university_id
          FROM eligible_teams t JOIN team_members tm ON tm.team_id=t.id AND tm.left_at IS NULL
        ), pairs AS (
          SELECT a.team_id, a.university_id AS university_a, b.university_id AS university_b
          FROM team_schools a JOIN team_schools b ON b.team_id=a.team_id AND a.university_id < b.university_id
        )
        SELECT ARRAY[university_a::text, university_b::text] AS "universityIds",
               count(DISTINCT team_id)::text AS "teamCount"
        FROM pairs GROUP BY university_a, university_b ORDER BY university_a, university_b`,
      prisma.$queryRaw<
        {
          firstSubmitLegacyUnknown: string;
          firstSubmitUnobservable: string;
          dropTeamsExcludedMissingSource: string;
        }[]
      >`
        SELECT
          (SELECT count(*) FROM submissions WHERE first_review_snapshot_status='LEGACY_UNKNOWN')::text AS "firstSubmitLegacyUnknown",
          (SELECT count(*) FROM submissions WHERE first_review_snapshot_status='UNOBSERVABLE'
            AND (${from ?? null}::timestamptz IS NULL OR first_review_at >= ${from ?? null}::timestamptz)
            AND (${to ?? null}::timestamptz IS NULL OR first_review_at <= ${to ?? null}::timestamptz))::text AS "firstSubmitUnobservable",
          (SELECT count(*) FROM teams t WHERE t.source='DROP_SESSION'
            AND (${from ?? null}::timestamptz IS NULL OR t.created_at >= ${from ?? null}::timestamptz)
            AND (${to ?? null}::timestamptz IS NULL OR t.created_at <= ${to ?? null}::timestamptz)
            AND NOT EXISTS (SELECT 1 FROM drop_rooms r JOIN drop_sessions s ON s.id=r.session_id WHERE r.id=t.created_from_room_id AND s.is_trial=false))::text AS "dropTeamsExcludedMissingSource"`,
      prisma.$queryRaw<N11SetupSource[]>`
        SELECT c.created_at AS "createdAt", c.status,
               (SELECT min(a.created_at) FROM audit_logs a
                WHERE a.target_type='COMPETITION' AND a.target_id=c.id
                  AND a.action='COMPETITION_PUBLISHED') AS "firstPublishedAt"
        FROM competitions c
        WHERE (${from ?? null}::timestamptz IS NULL OR c.created_at >= ${from ?? null}::timestamptz)
          AND (${to ?? null}::timestamptz IS NULL OR c.created_at <= ${to ?? null}::timestamptz)`,
    ]);
  const message = messageRows[0] ?? { reportCount: "0", messageCount: "0" };
  const quality = qualityRows[0] ?? {
    firstSubmitLegacyUnknown: "0",
    firstSubmitUnobservable: "0",
    dropTeamsExcludedMissingSource: "0",
  };
  const universitiesList = await prisma.$queryRaw<
    { universityId: string; code: string; name: string }[]
  >`
    SELECT DISTINCT u.id AS "universityId", u.code, u.name
    FROM teams t JOIN team_members tm ON tm.team_id=t.id AND tm.left_at IS NULL
    JOIN universities u ON u.id=tm.university_id
    WHERE (${from ?? null}::timestamptz IS NULL OR t.created_at >= ${from ?? null}::timestamptz)
      AND (${to ?? null}::timestamptz IS NULL OR t.created_at <= ${to ?? null}::timestamptz)
      AND NOT (t.source='DROP_SESSION' AND NOT EXISTS (
        SELECT 1 FROM drop_rooms r JOIN drop_sessions s ON s.id=r.session_id
        WHERE r.id=t.created_from_room_id AND s.is_trial=false
      )) ORDER BY u.name, u.id`;
  return {
    dropToTeam: countPair(dropRows[0] ?? { numerator: "0", denominator: "0" }),
    firstSubmitValid: countPair(submitRows[0] ?? { numerator: "0", denominator: "0" }),
    reports: {
      reportCount: asNumber(message.reportCount),
      messageCount: asNumber(message.messageCount),
    },
    universities: universityRows.map((row) => ({
      ...row,
      numerator: asNumber(row.numerator),
      denominator: asNumber(row.denominator),
    })),
    firstSubmitLegacyUnknown: asNumber(quality.firstSubmitLegacyUnknown),
    firstSubmitUnobservable: asNumber(quality.firstSubmitUnobservable),
    dropTeamsExcludedMissingSource: asNumber(quality.dropTeamsExcludedMissingSource),
    teamsByPair: pairRows.map((row) => ({
      universityIds: row.universityIds,
      teamCount: asNumber(row.teamCount),
    })),
    universitiesList,
    setupCompetitions: setupRows,
  };
}
