import {
  ApiError,
  assertAccess,
  calculateN11Metrics,
  competitionSetupDuration,
} from "@ud-nexus/core";
import { getCompetitionN11Sources, type PrismaClient } from "@ud-nexus/db";

import { isAncestorUnitMember } from "@/lib/access/organizer-unit-parent";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import type { organizerCompetitionStatsEndpoint } from "./endpoints";

export interface OrganizerCompetitionStatsDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

export function createOrganizerCompetitionStatsHandler(
  deps: OrganizerCompetitionStatsDeps = { prisma: getPrisma, now: () => new Date() },
): ApiHandler<typeof organizerCompetitionStatsEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const { principal } = await requirePrincipal(prisma, request, deps.now());
    const competition = await prisma.competition.findUnique({
      where: { id: params.competitionId },
      select: { id: true, organizerUnitId: true },
    });
    if (!competition) throw new ApiError("NOT_FOUND");
    // Thành viên đơn vị cấp trên xem được số liệu của mọi đơn vị bên dưới (ADR-44).
    if (!(await isAncestorUnitMember(prisma, principal.userId, competition.organizerUnitId))) {
      assertAccess(principal, {
        scope: "competitionOrganizer",
        competition,
        roles: ["LEAD", "COLLABORATOR"],
      });
    }

    const sources = await getCompetitionN11Sources(prisma, competition.id);
    if (!sources.setup) throw new ApiError("NOT_FOUND");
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
        competitionId: competition.id,
        metrics: {
          ...metricValues,
          setupDuration: competitionSetupDuration(sources.setup),
        },
        dataQuality,
      },
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}

export const getOrganizerCompetitionStatsHandler = createOrganizerCompetitionStatsHandler();
