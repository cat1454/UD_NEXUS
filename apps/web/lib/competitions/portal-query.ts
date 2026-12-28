// Điều kiện lọc của Cổng thông tin cuộc thi (API-16, G01).
import {
  COMPETITION_PHASE_STATUSES,
  vietnamYearRange,
  type CompetitionPhase,
} from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import {
  NO_GROUP_KEY,
  PUBLIC_COMPETITION_STATUSES,
  type CompetitionGroupBy,
  type PublicCompetitionStatus,
} from "./endpoints";

export interface CompetitionFilters {
  readonly organizerUnitId?: string;
  readonly status?: PublicCompetitionStatus;
  readonly phase?: CompetitionPhase;
  readonly year?: number;
  readonly field?: string;
  readonly keyword?: string;
  readonly closingSoon?: "true";
  readonly singleSchool?: "true";
  readonly hasDropSession?: "true";
}

const CLOSING_SOON_MS = 7 * 24 * 60 * 60 * 1000;

const PUBLIC_STATUS_SET = new Set<string>(PUBLIC_COMPETITION_STATUSES);

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

const fieldEquals = (field: string): Prisma.CompetitionWhereInput => ({
  field: { equals: escapeLikePattern(field), mode: "insensitive" },
});

function openedInYear(year: number): Prisma.CompetitionWhereInput {
  const { start, end } = vietnamYearRange(year);
  return { rounds: { some: { seq: 1, opensAt: { gte: start, lt: end } } } };
}

/** Phiên ghép đội thật, chưa bắt đầu và không bị đóng hay hoãn. */
export function upcomingDropSession(now: Date): Prisma.DropSessionWhereInput {
  return {
    isTrial: false,
    startsAt: { gte: now },
    status: { notIn: ["CLOSED", "POSTPONED"] },
  };
}

export function buildCompetitionWhere(
  query: CompetitionFilters,
  now: Date,
): Prisma.CompetitionWhereInput {
  const field = query.field?.trim();
  const keyword = query.keyword?.trim();
  const escapedKeyword =
    keyword === undefined || keyword === "" ? undefined : escapeLikePattern(keyword);
  const statusFilter: Prisma.CompetitionWhereInput["status"] =
    query.status !== undefined && PUBLIC_STATUS_SET.has(query.status)
      ? query.status
      : { in: [...PUBLIC_COMPETITION_STATUSES] };

  return {
    status: statusFilter,
    ...(query.phase === undefined
      ? {}
      : { AND: [{ status: { in: [...COMPETITION_PHASE_STATUSES[query.phase]] } }] }),
    ...(query.organizerUnitId === undefined ? {} : { organizerUnitId: query.organizerUnitId }),
    ...(field === undefined || field === "" ? {} : fieldEquals(field)),
    ...(query.closingSoon
      ? { registrationDeadline: { gte: now, lte: new Date(now.getTime() + CLOSING_SOON_MS) } }
      : {}),
    ...(query.singleSchool ? { minUniversities: { lte: 1 } } : {}),
    ...(query.hasDropSession ? { dropSessions: { some: upcomingDropSession(now) } } : {}),
    ...(query.year === undefined ? {} : openedInYear(query.year)),
    ...(escapedKeyword === undefined
      ? {}
      : {
          OR: [
            { title: { contains: escapedKeyword, mode: "insensitive" } },
            { slug: { contains: escapedKeyword, mode: "insensitive" } },
            { organizerUnit: { name: { contains: escapedKeyword, mode: "insensitive" } } },
          ],
        }),
  };
}

/** Cuộc thi thuộc một nhóm; `key` đã được endpoint kiểm đúng dạng theo `groupBy`. */
export function groupWhere(groupBy: CompetitionGroupBy, key: string): Prisma.CompetitionWhereInput {
  switch (groupBy) {
    case "UNIT":
      return { organizerUnitId: key };
    case "FIELD":
      return key === NO_GROUP_KEY ? { field: null } : fieldEquals(key);
    case "YEAR":
      return key === NO_GROUP_KEY ? { rounds: { none: { seq: 1 } } } : openedInYear(Number(key));
  }
}
