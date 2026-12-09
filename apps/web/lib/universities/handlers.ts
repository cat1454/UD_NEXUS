import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";

import type { listUniversitiesEndpoint } from "./endpoints";

export interface UniversityDeps {
  readonly prisma: () => PrismaClient;
}

export function createListUniversitiesHandler(
  deps: UniversityDeps,
): ApiHandler<typeof listUniversitiesEndpoint> {
  return async () => {
    const universities = await deps.prisma().university.findMany({
      where: { isActive: true },
      select: { id: true, code: true, name: true },
      orderBy: { code: "asc" },
    });
    return Response.json(universities);
  };
}
