// Bộ xử lý API-19 (G03, QT10, T-073): bảng công bố kết quả công khai, Lớp 1. Không đọc phiên: dữ liệu
// giống nhau với mọi người nên cache công khai an toàn. Mọi trường đọc ra đều chọn tường minh.
import { ApiError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler, RouteHandlerContext } from "@/lib/api/route";
import {
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
} from "@/lib/competitions/appearance";
import { competitionBannerUrl } from "@/lib/competitions/banner-url";
import { PUBLIC_COMPETITION_STATUSES } from "@/lib/competitions/endpoints";

import type { getPublicResultsEndpoint } from "./endpoints";
import { resultPhotoUrl } from "./photo-url";

export interface PublicResultsDeps {
  readonly prisma: () => PrismaClient;
}

const PUBLIC_OUTCOMES = ["AWARDED", "ADVANCED"] as const;
const MEDALS = ["GOLD", "SILVER", "BRONZE"] as const;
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
      select: {
        id: true,
        slug: true,
        title: true,
        bannerFileKey: true,
        ...COMPETITION_APPEARANCE_SELECT,
      },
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
      where: {
        roundId: round.id,
        status: "PUBLISHED",
        OR: [{ outcome: { in: [...PUBLIC_OUTCOMES] } }, { extraAwards: { some: {} } }],
      },
      select: {
        id: true,
        photoKey: true,
        outcome: true,
        awardTitle: true,
        medal: true,
        publicSummary: true,
        extraAwards: { select: { title: true } },
        team: {
          select: {
            name: true,
            members: {
              where: { leftAt: null },
              select: { university: { select: { code: true, name: true } } },
            },
          },
        },
      },
    });

    // Xếp theo loại kết quả rồi theo tên đội, không theo điểm hay thứ hạng nội bộ.
    // Đội dừng bước chỉ có mặt nhờ giải phụ: không lộ kết quả chính của đội đó.
    const teams = rows
      .filter((row) => PUBLIC_OUTCOMES.some((outcome) => outcome === row.outcome))
      .map((row) => ({
        teamName: row.team.name,
        outcome: row.outcome as (typeof PUBLIC_OUTCOMES)[number],
        awardTitle: row.awardTitle,
        medal: MEDALS.find((medal) => medal === row.medal) ?? null,
        publicSummary: row.publicSummary,
        photoUrl: resultPhotoUrl(competition.slug, row),
        schools: uniqueSchools(row.team.members.map((member) => member.university)),
        // PUBLIC_OK chỉ xác nhận khả năng truy cập. Chờ TV2 chốt trường sản phẩm
        // trong manifest chính thức trước khi xuất bất kỳ URL nào.
        productLinks: [],
      }))
      .sort(
        (a, b) =>
          (OUTCOME_ORDER[a.outcome] ?? 9) - (OUTCOME_ORDER[b.outcome] ?? 9) ||
          a.teamName.localeCompare(b.teamName, "vi"),
      );

    const extraAwards = rows
      .flatMap((row) =>
        row.extraAwards.map(({ title }) => ({
          title,
          teamName: row.team.name,
          schools: uniqueSchools(row.team.members.map((member) => member.university)),
        })),
      )
      .sort(
        (a, b) =>
          a.title.localeCompare(b.title, "vi") || a.teamName.localeCompare(b.teamName, "vi"),
      );

    return Response.json(
      {
        competition: {
          id: competition.id,
          slug: competition.slug,
          title: competition.title,
          bannerUrl: competitionBannerUrl(competition.slug, competition.bannerFileKey),
          appearance: competitionAppearance(competition),
        },
        round: { id: round.id, seq: round.seq, name: round.name },
        publishedAt: round.resultsPublishedAt.toISOString(),
        teams,
        extraAwards,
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
