// API-201, API-202 (N11, T-427): một hàm dựng số liệu dùng cho cả JSON và Excel nên hai nơi luôn khớp.
import { ApiError, type Principal } from "@ud-nexus/core";
import {
  getCompetitionStatistics,
  getCompetitionStatisticsOptions,
  type CompetitionStatisticsCounts,
  type CompetitionStatisticsOptions,
  type PrismaClient,
} from "@ud-nexus/db";

import { findUnitIdsWithDescendants } from "@/lib/access/organizer-unit-parent";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { excelResponse } from "@/lib/exports/excel-response";

import {
  NO_YEAR_KEY,
  type CompetitionStatisticsReport,
  type StatisticsCounts,
  type StatisticsGroupBy,
  type StatisticsQuery,
  type competitionStatisticsEndpoint,
  type exportCompetitionStatisticsEndpoint,
} from "./endpoints";
import { createStatisticsWorkbook } from "./workbook";

export interface StatisticsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

const defaultDeps: StatisticsDeps = { prisma: getPrisma, now: () => new Date() };

/** Đơn vị được xem, gồm mọi đơn vị bên dưới (ADR-44); `null` là toàn hệ thống. */
async function statisticsScope(
  prisma: PrismaClient,
  principal: Principal,
  organizerUnitId?: string,
): Promise<string[] | null> {
  if (principal.systemRole === "ADMIN") return null;
  const unitIds = await findUnitIdsWithDescendants(
    prisma,
    principal.grants.organizerUnits.map((grant) => grant.organizerUnitId),
  );
  if (unitIds.length === 0) throw new ApiError("FORBIDDEN");
  if (organizerUnitId !== undefined && !unitIds.includes(organizerUnitId)) {
    throw new ApiError("FORBIDDEN");
  }
  return unitIds;
}

const withRate = (counts: CompetitionStatisticsCounts): StatisticsCounts => ({
  ...counts,
  submissionRate: counts.teams === 0 ? null : counts.submittedTeams / counts.teams,
});

function groupLabel(
  groupBy: StatisticsGroupBy,
  key: string | null,
  options: CompetitionStatisticsOptions,
): string {
  if (groupBy === "YEAR") return key === null ? "Chưa có lịch vòng 1" : `Năm ${key}`;
  const names = groupBy === "UNIT" ? options.units : options.universities;
  return names.find(({ id }) => id === key)?.name ?? "Không rõ";
}

async function buildReport(
  { prisma: getClient, now }: StatisticsDeps,
  request: Request,
  query: StatisticsQuery,
): Promise<CompetitionStatisticsReport> {
  const prisma = getClient();
  const requestedAt = now();
  const { principal } = await requirePrincipal(prisma, request, requestedAt);
  const scopeUnitIds = await statisticsScope(prisma, principal, query.organizerUnitId);
  const [statistics, options] = await Promise.all([
    getCompetitionStatistics(prisma, { ...query, scopeUnitIds, now: requestedAt }),
    getCompetitionStatisticsOptions(prisma, scopeUnitIds),
  ]);
  const rows = statistics.groups
    .map(({ key, ...counts }) => ({
      key: key ?? NO_YEAR_KEY,
      label: groupLabel(query.groupBy, key, options),
      ...withRate(counts),
    }))
    .sort((a, b) =>
      query.groupBy === "YEAR"
        ? Number(a.key === NO_YEAR_KEY) - Number(b.key === NO_YEAR_KEY) ||
          Number(b.key) - Number(a.key)
        : a.label.localeCompare(b.label, "vi"),
    );
  return {
    scope: scopeUnitIds === null ? "SYSTEM" : "UNITS",
    filters: {
      groupBy: query.groupBy,
      year: query.year ?? null,
      organizerUnitId: query.organizerUnitId ?? null,
      universityId: query.universityId ?? null,
    },
    total: withRate(statistics.total),
    rows,
    options: {
      years: [...options.years],
      units: [...options.units],
      universities: [...options.universities],
    },
  };
}

export function createCompetitionStatisticsHandler(
  deps: StatisticsDeps = defaultDeps,
): ApiHandler<typeof competitionStatisticsEndpoint> {
  return async ({ request, query }) =>
    Response.json(await buildReport(deps, request, query), {
      headers: { "cache-control": "private, no-store" },
    });
}

export function createExportCompetitionStatisticsHandler(
  deps: StatisticsDeps = defaultDeps,
): ApiHandler<typeof exportCompetitionStatisticsEndpoint> {
  return async ({ request, query }) => {
    const workbook = createStatisticsWorkbook(await buildReport(deps, request, query));
    return excelResponse(workbook, "thong-ke-cuoc-thi.xlsx");
  };
}
