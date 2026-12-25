// Tra cứu đơn vị chủ trì và GVHD NCKH (R01, R03, QT13, T-155):
// API-156 GET /api/v1/research-projects/units
// API-157 GET /api/v1/research-projects/advisors
import { pageMeta, toSkipTake } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import { authorizedApiRoute } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import type { OrganizerUnitType } from "@/lib/competitions/endpoints";

import type { ResearchDeps } from "./deps";
import { listResearchAdvisorsEndpoint, listResearchUnitsEndpoint } from "./endpoints";

export function listResearchUnitsRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listResearchUnitsEndpoint, async (request) => {
    const prisma = deps.prisma();
    await requireSession(prisma, request, deps.now(), { requireActive: true });

    return async ({ query }) => {
      const keyword = query.keyword && query.keyword.length > 0 ? query.keyword : undefined;
      const where: Prisma.OrganizerUnitWhereInput = {
        status: "APPROVED",
        ...(query.universityId !== undefined ? { universityId: query.universityId } : {}),
        ...(keyword !== undefined ? { name: { contains: keyword, mode: "insensitive" } } : {}),
      };
      const { skip, take } = toSkipTake(query);
      const [rows, total] = await Promise.all([
        prisma.organizerUnit.findMany({
          where,
          orderBy: [{ name: "asc" }, { id: "asc" }],
          skip,
          take,
          select: { id: true, name: true, unitType: true, universityId: true },
        }),
        prisma.organizerUnit.count({ where }),
      ]);

      return Response.json({
        data: rows.map((row) => ({
          unitId: row.id,
          name: row.name,
          unitType: row.unitType as OrganizerUnitType,
          universityId: row.universityId,
        })),
        meta: pageMeta(query, total),
      });
    };
  });
}

/**
 * Đồng bộ với quy tắc kiểm tra GVHD ở T-153/T-155: tài khoản STAFF chưa ẩn danh hóa, đang ACTIVE hoặc
 * ANON_RESTRICTED đã hết hạn (anon_restricted_until <= now).
 */
export function eligibleAdvisorWhere(now: Date) {
  return {
    systemRole: "STAFF",
    anonymizedAt: null,
    OR: [
      { accountStatus: "ACTIVE" },
      { accountStatus: "ANON_RESTRICTED", anonRestrictedUntil: { lte: now } },
    ],
  } satisfies Prisma.UserWhereInput;
}

export function listResearchAdvisorsRoute(deps: ResearchDeps) {
  return authorizedApiRoute(listResearchAdvisorsEndpoint, async (request) => {
    const prisma = deps.prisma();
    const now = deps.now();
    await requireSession(prisma, request, now, { requireActive: true });

    return async ({ query }) => {
      const q = query.q && query.q.length > 0 ? query.q : undefined;
      const where: Prisma.UserWhereInput = {
        ...eligibleAdvisorWhere(now),
        ...(query.universityId !== undefined ? { universityId: query.universityId } : {}),
        ...(q !== undefined ? { fullName: { contains: q, mode: "insensitive" } } : {}),
      };
      const { skip, take } = toSkipTake(query);
      const [rows, total] = await Promise.all([
        prisma.user.findMany({
          where,
          orderBy: [{ fullName: "asc" }, { id: "asc" }],
          skip,
          take,
          select: { id: true, fullName: true, universityId: true },
        }),
        prisma.user.count({ where }),
      ]);

      return Response.json({
        data: rows.map((row) => ({
          userId: row.id,
          displayName: row.fullName,
          universityId: row.universityId,
        })),
        meta: pageMeta(query, total),
      });
    };
  });
}
