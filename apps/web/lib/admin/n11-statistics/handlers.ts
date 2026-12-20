import { calculateN11Metrics, systemSetupDuration } from "@ud-nexus/core";
import { getSystemN11Sources, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireAdminSession } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import type { adminN11StatsEndpoint } from "./endpoints";

export interface AdminN11StatsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export const defaultAdminN11StatsDeps: AdminN11StatsDeps = {
  prisma: getPrisma,
  now: () => new Date(),
};

export function createAdminN11StatsHandler(
  deps: AdminN11StatsDeps = defaultAdminN11StatsDeps,
): ApiHandler<typeof adminN11StatsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    await requireAdminSession(prisma, request, deps.now());
    const from = query.from === undefined ? undefined : new Date(query.from);
    const to = query.to === undefined ? undefined : new Date(query.to);
    const sources = await getSystemN11Sources(prisma, from, to);
    const metrics = calculateN11Metrics({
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
    const { dataQuality, ...metricValues } = metrics;
    return Response.json(
      {
        period: { from: query.from ?? null, to: query.to ?? null },
        universities: sources.universitiesList,
        pairs: sources.teamsByPair,
        metrics: {
          ...metricValues,
          setupDuration: systemSetupDuration(sources.setupCompetitions),
        },
        dataQuality,
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}

export const getAdminN11StatsHandler = createAdminN11StatsHandler();
