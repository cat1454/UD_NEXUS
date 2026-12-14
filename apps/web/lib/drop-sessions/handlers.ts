// Bộ xử lý API-45: danh sách Phiên ghép đội công khai (N01, G01, QT4).
import type { DropAxis } from "@ud-nexus/core";
import type { Prisma } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { optionalSession } from "@/lib/auth/guard";
import { PUBLIC_COMPETITION_STATUSES } from "@/lib/competitions/endpoints";

import type { DropSessionListDeps } from "./deps";
import type {
  DropFilterStatus,
  DropRegistrationKind,
  DropSessionStatus,
  listDropSessionsEndpoint,
} from "./endpoints";

const DROP_SESSION_SELECT = {
  id: true,
  competitionId: true,
  startsAt: true,
  batch: true,
  status: true,
  promptSnapshot: true,
} as const satisfies Prisma.DropSessionSelect;

const DROP_SESSION_PUBLIC_SELECT = {
  id: true,
  competitionId: true,
  startsAt: true,
  batch: true,
  status: true,
} as const satisfies Prisma.DropSessionSelect;

const MY_REGISTRATION_SELECT = {
  id: true,
  sessionId: true,
  kind: true,
  teamId: true,
  primaryAxis: true,
  secondaryAxis: true,
  filterStatus: true,
  confirmedAt: true,
} as const satisfies Prisma.DropRegistrationSelect;

type SelectedMyRegistration = Prisma.DropRegistrationGetPayload<{
  select: typeof MY_REGISTRATION_SELECT;
}>;

export function createListDropSessionsHandler(
  deps: DropSessionListDeps,
): ApiHandler<typeof listDropSessionsEndpoint> {
  return async ({ query, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await optionalSession(prisma, request, now);

    const where = buildDropSessionWhere(query, now);

    if (session === null) {
      const rows = await prisma.dropSession.findMany({
        where,
        select: DROP_SESSION_PUBLIC_SELECT,
        orderBy: [{ startsAt: "asc" }, { batch: "asc" }, { id: "asc" }],
      });
      return Response.json(
        rows.map((row) => ({
          sessionId: row.id,
          competitionId: row.competitionId,
          startsAt: row.startsAt.toISOString(),
          batch: row.batch,
          status: row.status as DropSessionStatus,
        })),
      );
    }

    const rows = await prisma.dropSession.findMany({
      where,
      select: DROP_SESSION_SELECT,
      orderBy: [{ startsAt: "asc" }, { batch: "asc" }, { id: "asc" }],
    });

    const registrationBySession = new Map<string, SelectedMyRegistration>();
    if (rows.length > 0) {
      // Gom đăng ký của người dùng hiện tại trong 1 lần truy vấn để tránh N+1.
      const registrations = await prisma.dropRegistration.findMany({
        where: {
          userId: session.user.id,
          sessionId: { in: rows.map((row) => row.id) },
        },
        select: MY_REGISTRATION_SELECT,
      });
      for (const reg of registrations) {
        registrationBySession.set(reg.sessionId, reg);
      }
    }

    return Response.json(
      rows.map((row) => {
        const reg = registrationBySession.get(row.id);
        return {
          sessionId: row.id,
          competitionId: row.competitionId,
          startsAt: row.startsAt.toISOString(),
          batch: row.batch,
          status: row.status as DropSessionStatus,
          prompt: row.promptSnapshot,
          myRegistration:
            reg === undefined
              ? null
              : {
                  registrationId: reg.id,
                  kind: reg.kind as DropRegistrationKind,
                  teamId: reg.teamId,
                  primaryAxis: reg.primaryAxis as DropAxis,
                  secondaryAxis: (reg.secondaryAxis as DropAxis | null) ?? null,
                  filterStatus: reg.filterStatus as DropFilterStatus,
                  confirmedAt: reg.confirmedAt === null ? null : reg.confirmedAt.toISOString(),
                },
        };
      }),
    );
  };
}

function buildDropSessionWhere(
  query: {
    readonly competitionId?: string;
    readonly from?: string;
    readonly to?: string;
  },
  now: Date,
): Prisma.DropSessionWhereInput {
  const hasExplicitRange = query.from !== undefined || query.to !== undefined;
  const startsAtFilter: Prisma.DateTimeFilter<"DropSession"> = hasExplicitRange
    ? {
        ...(query.from === undefined ? {} : { gte: new Date(query.from) }),
        ...(query.to === undefined ? {} : { lte: new Date(query.to) }),
      }
    : { gte: now };

  return {
    isTrial: false,
    competition: {
      status: { in: [...PUBLIC_COMPETITION_STATUSES] },
    },
    ...(query.competitionId === undefined ? {} : { competitionId: query.competitionId }),
    startsAt: startsAtFilter,
  };
}
