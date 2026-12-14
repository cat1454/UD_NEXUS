// Bộ xử lý API-16: tra cứu Cổng thông tin cuộc thi công khai (G01).
import { pageMeta, toSkipTake } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { optionalSession } from "@/lib/auth/guard";

import type { CompetitionPortalDeps } from "./deps";
import {
  PUBLIC_COMPETITION_STATUSES,
  parseCompetitionSort,
  type CompetitionTemplate,
  type OrganizerUnitType,
  type PublicCompetitionStatus,
  type listCompetitionsEndpoint,
} from "./endpoints";

const PUBLIC_STATUS_SET = new Set<string>(PUBLIC_COMPETITION_STATUSES);

const COMPETITION_CARD_SELECT = {
  id: true,
  slug: true,
  title: true,
  template: true,
  status: true,
  field: true,
  registrationDeadline: true,
  minTeamSize: true,
  maxTeamSize: true,
  minUniversities: true,
  organizerUnit: {
    select: {
      id: true,
      name: true,
      unitType: true,
      university: {
        select: {
          id: true,
          code: true,
          name: true,
        },
      },
    },
  },
} as const satisfies Prisma.CompetitionSelect;

type SelectedCompetition = Prisma.CompetitionGetPayload<{
  select: typeof COMPETITION_CARD_SELECT;
}>;

export function createListCompetitionsHandler(
  deps: CompetitionPortalDeps,
): ApiHandler<typeof listCompetitionsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    await optionalSession(prisma, request, now);

    const where = buildCompetitionWhere(query);
    const orderBy = buildCompetitionOrderBy(query.sort);
    const { skip, take } = toSkipTake(query);

    const [rows, total] = await prisma.$transaction([
      prisma.competition.findMany({
        where,
        select: COMPETITION_CARD_SELECT,
        orderBy,
        skip,
        take,
      }),
      prisma.competition.count({ where }),
    ]);

    const nextDropByCompetition = new Map<string, Date>();
    if (rows.length > 0) {
      // Gom truy vấn phiên ghép đội sắp tới trong 1 lần groupBy để tránh N+1.
      const grouped = await prisma.dropSession.groupBy({
        by: ["competitionId"],
        where: {
          competitionId: { in: rows.map((row) => row.id) },
          isTrial: false,
          startsAt: { gte: now },
          status: { notIn: ["CLOSED", "POSTPONED"] },
        },
        _min: { startsAt: true },
      });
      for (const item of grouped) {
        if (item._min.startsAt !== null) {
          nextDropByCompetition.set(item.competitionId, item._min.startsAt);
        }
      }
    }

    return Response.json({
      data: rows.map((row) =>
        serializeCompetitionCard(row, nextDropByCompetition.get(row.id) ?? null),
      ),
      meta: pageMeta(query, total),
    });
  };
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

function buildCompetitionWhere(query: {
  readonly organizerUnitId?: string;
  readonly status?: PublicCompetitionStatus;
  readonly field?: string;
  readonly keyword?: string;
}): Prisma.CompetitionWhereInput {
  const field = query.field?.trim();
  const keyword = query.keyword?.trim();
  const escapedField = field === undefined || field === "" ? undefined : escapeLikePattern(field);
  const escapedKeyword =
    keyword === undefined || keyword === "" ? undefined : escapeLikePattern(keyword);
  const statusFilter: Prisma.CompetitionWhereInput["status"] =
    query.status !== undefined && PUBLIC_STATUS_SET.has(query.status)
      ? query.status
      : { in: [...PUBLIC_COMPETITION_STATUSES] };

  return {
    status: statusFilter,
    ...(query.organizerUnitId === undefined ? {} : { organizerUnitId: query.organizerUnitId }),
    ...(escapedField === undefined ? {} : { field: { equals: escapedField, mode: "insensitive" } }),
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

function buildCompetitionOrderBy(
  sortRaw: string | undefined,
): Prisma.CompetitionOrderByWithRelationInput[] {
  if (sortRaw === undefined) {
    return [{ registrationDeadline: "asc" }, { createdAt: "desc" }, { id: "asc" }];
  }
  const clauses = parseCompetitionSort(sortRaw);
  if (clauses === null || clauses.length === 0) {
    return [{ registrationDeadline: "asc" }, { createdAt: "desc" }, { id: "asc" }];
  }
  const orderBy: Prisma.CompetitionOrderByWithRelationInput[] = clauses.map((clause) => ({
    [clause.field]: clause.direction,
  }));
  orderBy.push({ id: "asc" });
  return orderBy;
}

function serializeCompetitionCard(row: SelectedCompetition, nextDropSessionAt: Date | null) {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    template: row.template as CompetitionTemplate,
    status: row.status as PublicCompetitionStatus,
    field: row.field,
    registrationDeadline: row.registrationDeadline.toISOString(),
    interSchoolRequirement: {
      minTeamSize: row.minTeamSize,
      maxTeamSize: row.maxTeamSize,
      minUniversities: row.minUniversities,
    },
    nextDropSessionAt: nextDropSessionAt === null ? null : nextDropSessionAt.toISOString(),
    organizerUnit: {
      id: row.organizerUnit.id,
      name: row.organizerUnit.name,
      unitType: row.organizerUnit.unitType as OrganizerUnitType,
      university: {
        id: row.organizerUnit.university.id,
        code: row.organizerUnit.university.code,
        name: row.organizerUnit.university.name,
      },
    },
  };
}
