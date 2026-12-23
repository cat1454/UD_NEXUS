import { calculateN11Metrics, systemSetupDuration } from "@ud-nexus/core";
import { getSystemN11Sources, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { excelResponse } from "@/lib/exports/excel-response";

import type {
  AdminN11Report,
  adminN11StatsEndpoint,
  exportAdminN11StatsEndpoint,
} from "./endpoints";
import { createInterSchoolWorkbook } from "./workbook";

export interface AdminN11StatsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export const defaultAdminN11StatsDeps: AdminN11StatsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};

async function buildReport(
  deps: AdminN11StatsDeps,
  request: Request,
  query: { readonly from?: string; readonly to?: string },
): Promise<AdminN11Report> {
  const prisma = deps.prisma();
  await requireAdminSession(prisma, request, deps.now());
  const from = query.from === undefined ? undefined : new Date(query.from);
  const to = query.to === undefined ? undefined : new Date(query.to);
  const sources = await getSystemN11Sources(prisma, from, to);
  const { dataQuality, ...metrics } = calculateN11Metrics({
    dropToTeam: sources.dropToTeam,
    firstSubmitValid: sources.firstSubmitValid,
    reports: sources.reports,
    universities: sources.universities,
    dataQuality: {
      firstSubmitLegacyUnknown: sources.firstSubmitLegacyUnknown,
      firstSubmitUnobservable: sources.firstSubmitUnobservable,
      dropTeamsExcludedMissingSource: sources.dropTeamsExcludedMissingSource,
    },
  });
  return {
    period: { from: query.from ?? null, to: query.to ?? null },
    universities: [...sources.universitiesList],
    pairs: sources.teamsByPair.map(({ universityIds: [first, second], teamCount }) => ({
      universityIds: [first, second],
      teamCount,
    })),
    metrics: {
      ...metrics,
      interSchoolRateByUniversity: [...metrics.interSchoolRateByUniversity],
      setupDuration: systemSetupDuration(sources.setupCompetitions),
    },
    dataQuality,
  };
}

export function createAdminN11StatsHandler(
  deps: AdminN11StatsDeps = defaultAdminN11StatsDeps,
): ApiHandler<typeof adminN11StatsEndpoint> {
  return async ({ query, request }) =>
    Response.json(await buildReport(deps, request, query), {
      headers: { "cache-control": "private, no-store" },
    });
}

export function createExportAdminN11StatsHandler(
  deps: AdminN11StatsDeps = defaultAdminN11StatsDeps,
): ApiHandler<typeof exportAdminN11StatsEndpoint> {
  return async ({ query, request }) => {
    const workbook = createInterSchoolWorkbook(await buildReport(deps, request, query));
    return excelResponse(workbook, "ma-tran-lien-truong.xlsx");
  };
}

export const getAdminN11StatsHandler = createAdminN11StatsHandler();
export const exportAdminN11StatsHandler = createExportAdminN11StatsHandler();
