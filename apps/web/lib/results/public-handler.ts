// Bộ xử lý API-19 (G03, QT10, T-073): bảng công bố kết quả công khai, Lớp 1. Không đọc phiên: dữ liệu
// giống nhau với mọi người nên cache công khai an toàn. Mọi trường đọc ra đều chọn tường minh.
import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler, RouteHandlerContext } from "@/lib/api/route";
import { PUBLIC_COMPETITION_STATUSES } from "@/lib/competitions/endpoints";

import type { getPublicResultsEndpoint } from "./endpoints";

export interface PublicResultsDeps {
  readonly prisma: () => PrismaClient;
}

const PUBLIC_OUTCOMES = ["AWARDED", "ADVANCED"] as const;
const OUTCOME_ORDER: Record<string, number> = { AWARDED: 0, ADVANCED: 1 };
const PUBLIC_CACHE_CONTROL = "public, max-age=60";
const NO_STORE = "no-store";

const ROUND_SELECT = {
  id: true,
  seq: true,
  name: true,
  resultsPublishAt: true,
  resultsPublishedAt: true,
} as const;

function notPublished(publishAt: Date | null | undefined): ApiError {
  return new ApiError("RESULTS_NOT_PUBLISHED", {
    ...(publishAt ? { details: { publishAt: publishAt.toISOString() } } : {}),
  });
}

export function createPublicResultsHandler(
  deps: PublicResultsDeps,
): ApiHandler<typeof getPublicResultsEndpoint> {
  return async ({ params, query }) => {
    const prisma = deps.prisma();
    const competition = await prisma.competition.findFirst({
      where: { slug: params.slug, status: { in: [...PUBLIC_COMPETITION_STATUSES] } },
      select: { id: true, slug: true, title: true },
    });
    if (competition === null) throw new ApiError("NOT_FOUND");

    // roundId của cuộc thi khác trả đúng 404 NOT_FOUND như vòng không tồn tại: không lộ gì.
    const round =
      query.roundId === undefined
        ? await latestRound(prisma, competition.id)
        : await prisma.round.findFirst({
            where: { id: query.roundId, competitionId: competition.id },
            select: ROUND_SELECT,
          });
    if (round === null && query.roundId !== undefined) throw new ApiError("NOT_FOUND");
    if (round === null) throw notPublished(null);
    if (round.resultsPublishedAt === null) throw notPublished(round.resultsPublishAt);

    const rows = await prisma.competitionResult.findMany({
      where: { roundId: round.id, status: "PUBLISHED", outcome: { in: [...PUBLIC_OUTCOMES] } },
      select: {
        outcome: true,
        awardTitle: true,
        publicSummary: true,
        team: {
          select: {
            name: true,
            members: {
              where: { leftAt: null },
              select: { university: { select: { code: true, name: true } } },
            },
            submissions: {
              where: { roundId: round.id },
              select: {
                links: { where: { checkStatus: "PUBLIC_OK" }, select: { url: true, host: true } },
              },
            },
          },
        },
      },
    });

    // Xếp theo loại kết quả rồi theo tên đội, không theo điểm hay thứ hạng nội bộ.
    const teams = rows
      .map((row) => ({
        teamName: row.team.name,
        outcome: row.outcome as (typeof PUBLIC_OUTCOMES)[number],
        awardTitle: row.awardTitle,
        publicSummary: row.publicSummary,
        schools: uniqueSchools(row.team.members.map((member) => member.university)),
        productLinks: row.team.submissions.flatMap((submission) => submission.links),
      }))
      .sort(
        (a, b) =>
          (OUTCOME_ORDER[a.outcome] ?? 9) - (OUTCOME_ORDER[b.outcome] ?? 9) ||
          a.teamName.localeCompare(b.teamName, "vi"),
      );

    return Response.json(
      {
        competition: { slug: competition.slug, title: competition.title },
        round: { id: round.id, seq: round.seq, name: round.name },
        publishedAt: round.resultsPublishedAt.toISOString(),
        teams,
      },
      { headers: { "Cache-Control": PUBLIC_CACHE_CONTROL } },
    );
  };
}

/** Vòng mới nhất đã công bố; chưa có thì vòng sắp công bố sớm nhất để trả `publishAt`. */
async function latestRound(prisma: PrismaClient, competitionId: string) {
  const published = await prisma.round.findFirst({
    where: { competitionId, resultsPublishedAt: { not: null } },
    orderBy: { seq: "desc" },
    select: ROUND_SELECT,
  });
  if (published !== null) return published;
  return prisma.round.findFirst({
    where: { competitionId, resultsPublishAt: { not: null } },
    orderBy: { resultsPublishAt: "asc" },
    select: ROUND_SELECT,
  });
}

function uniqueSchools(schools: readonly { code: string; name: string }[]) {
  const byCode = new Map(schools.map((school) => [school.code, school]));
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/** Lỗi (404 chưa công bố, không tìm thấy...) không được lưu cache: công bố xong phải thấy ngay. */
export function noStoreOnError(
  route: (request: Request, context?: RouteHandlerContext) => Promise<Response>,
): (request: Request, context?: RouteHandlerContext) => Promise<Response> {
  return async (request, context) => {
    const response = await route(request, context);
    if (response.status >= 400) response.headers.set("Cache-Control", NO_STORE);
    return response;
  };
}
