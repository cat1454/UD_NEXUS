// Bộ xử lý API-16, API-17, API-18: Cổng thông tin và chi tiết cuộc thi (G01, G02).
import {
  ApiError,
  COMPETITION_PHASE_STATUSES,
  DROP_COLLECTING_MS,
  ORGANIZER_MEMBER_ROLES,
  decideAccess,
  pageMeta,
  toSkipTake,
  type CompetitionRef,
  type Principal,
  unitUniversity,
} from "@ud-nexus/core";
import { findAccessGrants, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { optionalSession } from "@/lib/auth/guard";
import { unitLogoUrl } from "@/lib/organizer-units/files";
import { fileVersion } from "@/lib/uploads/file-version";
import { imageContentTypeFromKey } from "@/lib/uploads/image-content-type";
import type { ActiveSession } from "@/lib/auth/session";

import type { CompetitionDetailDeps, CompetitionPortalDeps } from "./deps";
import {
  APPEARANCE_ASSET_COLUMNS,
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
} from "./appearance";
import { competitionBannerUrl } from "./banner-url";
import {
  parseCompetitionSort,
  type CompetitionStatus,
  type CompetitionTemplate,
  type DropSessionStatus,
  type OrganizerUnitType,
  type PublicCompetitionStatus,
  type RoundStatus,
  type getCompetitionAppearanceAssetEndpoint,
  type getCompetitionBannerEndpoint,
  type getCompetitionDetailEndpoint,
  type getCompetitionRulesFileEndpoint,
  type listCompetitionsEndpoint,
} from "./endpoints";
import { loadCompetitionArchives } from "./portal-archive";
import { countCompetitionGroups } from "./portal-groups";
import { buildCompetitionWhere, groupWhere, upcomingDropSession } from "./portal-query";

const PAST_STATUSES = new Set<string>(COMPETITION_PHASE_STATUSES.PAST);

const COMPETITION_CARD_SELECT = {
  ...COMPETITION_APPEARANCE_SELECT,
  bannerFileKey: true,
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
  councilRequired: true,
  organizerUnit: {
    select: {
      id: true,
      name: true,
      unitType: true,
      logoFileKey: true,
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

    const filters = buildCompetitionWhere(query, now);
    // Số lượng từng nhóm tính trên bộ lọc chung; `group` chỉ thu hẹp danh sách trả về.
    const where =
      query.groupBy === undefined || query.group === undefined
        ? filters
        : { AND: [filters, groupWhere(query.groupBy, query.group)] };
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
          ...upcomingDropSession(now),
        },
        _min: { startsAt: true },
      });
      for (const item of grouped) {
        if (item._min.startsAt !== null) {
          nextDropByCompetition.set(item.competitionId, item._min.startsAt);
        }
      }
    }

    const [archives, groups] = await Promise.all([
      loadCompetitionArchives(
        prisma,
        rows.filter((row) => PAST_STATUSES.has(row.status)).map((row) => row.id),
        now,
      ),
      query.groupBy === undefined ? null : countCompetitionGroups(prisma, query.groupBy, filters),
    ]);

    return Response.json({
      data: rows.map((row) => ({
        ...serializeCompetitionCard(row, nextDropByCompetition.get(row.id) ?? null),
        archive: archives.get(row.id) ?? null,
      })),
      meta: pageMeta(query, total),
      groups,
    });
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
    bannerUrl: competitionBannerUrl(row.slug, row.bannerFileKey),
    appearance: competitionAppearance(row),
    organizerUnit: serializeOrganizerUnit(row.organizerUnit),
    ...(row.councilRequired ? { councilRequired: true } : {}),
  };
}

function serializeOrganizerUnit(unit: SelectedCompetition["organizerUnit"]) {
  return {
    id: unit.id,
    name: unit.name,
    unitType: unit.unitType as OrganizerUnitType,
    university: unitUniversity(unit.university),
    logoUrl: unitLogoUrl(unit),
  };
}

async function assertCanViewCompetition(
  prisma: PrismaClient,
  competition: CompetitionRef & { readonly status: string },
  session: ActiveSession | null,
): Promise<void> {
  if (competition.status !== "DRAFT") return;
  if (session === null) {
    throw new ApiError("NOT_FOUND");
  }
  const grants = await findAccessGrants(prisma, session.user.id);
  const principal: Principal = {
    userId: session.user.id,
    systemRole: session.user.systemRole,
    grants,
  };
  const decision = decideAccess(principal, {
    scope: "competitionOrganizer",
    competition,
    roles: ORGANIZER_MEMBER_ROLES,
  });
  if (decision !== "ALLOW") {
    throw new ApiError("NOT_FOUND");
  }
}

/**
 * Làm sạch tên tệp PDF cho header `Content-Disposition: attachment`, chặn ký tự điều khiển và chèn header.
 */
export function sanitizePdfFilename(rawName: string): string {
  const withoutControls = [...rawName]
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 0x20 && code !== 0x7f && ch !== '"' && ch !== "\\" && ch !== "/" && ch !== ";";
    })
    .join("");
  const cleaned = withoutControls
    .replace(/[^A-Za-z0-9._-]/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");
  const base = cleaned === "" ? "rules" : cleaned;
  return base.toLowerCase().endsWith(".pdf") ? base : `${base}.pdf`;
}

/** API-17: Xem chi tiết cuộc thi (G02). */
export function createGetCompetitionDetailHandler(
  deps: CompetitionPortalDeps,
): ApiHandler<typeof getCompetitionDetailEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await optionalSession(prisma, request, now);
    const dropWindowStart = new Date(now.getTime() - DROP_COLLECTING_MS);

    const competition = await prisma.competition.findUnique({
      where: { slug: params.slug },
      select: {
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
        organizerUnitId: true,
        eligibilitySummary: true,
        prizeStructure: true,
        contactEmail: true,
        councilRequired: true,
        rulesFileKey: true,
        bannerFileKey: true,
        ...COMPETITION_APPEARANCE_SELECT,
        organizerUnit: {
          select: {
            id: true,
            name: true,
            unitType: true,
            logoFileKey: true,
            university: {
              select: {
                id: true,
                code: true,
                name: true,
              },
            },
          },
        },
        rounds: {
          orderBy: { seq: "asc" },
          select: {
            id: true,
            seq: true,
            name: true,
            status: true,
            opensAt: true,
            submissionDeadline: true,
            extensionCount: true,
            judgingDeadline: true,
            mentoringEnabled: true,
            mentorSessionsPerTeam: true,
            resultsPublishAt: true,
            resultsPublishedAt: true,
          },
        },
        rubricCriteria: {
          orderBy: [{ displayOrder: "asc" }, { tieBreakPriority: "asc" }],
          select: {
            id: true,
            name: true,
            description: true,
            tieBreakPriority: true,
            displayOrder: true,
          },
        },
        dropSessions: {
          where: {
            isTrial: false,
            startsAt: { gte: dropWindowStart },
            status: { notIn: ["CLOSED", "POSTPONED"] },
          },
          orderBy: [{ startsAt: "asc" }, { batch: "asc" }, { id: "asc" }],
          select: {
            id: true,
            startsAt: true,
            batch: true,
            status: true,
          },
        },
      },
    });

    if (competition === null) {
      throw new ApiError("NOT_FOUND");
    }

    await assertCanViewCompetition(prisma, competition, session);

    const hasRulesFile =
      typeof competition.rulesFileKey === "string" && competition.rulesFileKey.trim() !== "";

    return Response.json({
      id: competition.id,
      slug: competition.slug,
      title: competition.title,
      template: competition.template as CompetitionTemplate,
      status: competition.status as CompetitionStatus,
      field: competition.field,
      registrationDeadline: competition.registrationDeadline.toISOString(),
      interSchoolRequirement: {
        minTeamSize: competition.minTeamSize,
        maxTeamSize: competition.maxTeamSize,
        minUniversities: competition.minUniversities,
      },
      eligibilitySummary: competition.eligibilitySummary,
      prizeStructure: competition.prizeStructure,
      contactEmail: competition.contactEmail,
      bannerUrl: competitionBannerUrl(competition.slug, competition.bannerFileKey),
      appearance: competitionAppearance(competition),
      ...(competition.councilRequired ? { councilRequired: true } : {}),
      rulesFileUrl: hasRulesFile
        ? `/api/v1/competitions/${encodeURIComponent(competition.slug)}/rules-file`
        : null,
      organizerUnit: serializeOrganizerUnit(competition.organizerUnit),
      rounds: competition.rounds.map((round) => ({
        id: round.id,
        seq: round.seq,
        name: round.name,
        status: round.status as RoundStatus,
        opensAt: round.opensAt.toISOString(),
        submissionDeadline: round.submissionDeadline.toISOString(),
        extensionCount: round.extensionCount,
        judgingDeadline: round.judgingDeadline?.toISOString() ?? null,
        mentoringEnabled: round.mentoringEnabled,
        mentorSessionsPerTeam: round.mentorSessionsPerTeam,
        resultsPublishAt: round.resultsPublishAt?.toISOString() ?? null,
        resultsPublishedAt: round.resultsPublishedAt?.toISOString() ?? null,
      })),
      rubricCriteria: competition.rubricCriteria.map((criterion) => ({
        id: criterion.id,
        name: criterion.name,
        description: criterion.description,
        tieBreakPriority: criterion.tieBreakPriority,
        displayOrder: criterion.displayOrder,
      })),
      dropSessions: competition.dropSessions.map((dropSession) => ({
        id: dropSession.id,
        startsAt: dropSession.startsAt.toISOString(),
        batch: dropSession.batch,
        status: dropSession.status as DropSessionStatus,
      })),
    });
  };
}

/** API-18: Tải thể lệ PDF của cuộc thi (G02). */
export function createGetCompetitionRulesFileHandler(
  deps: CompetitionDetailDeps,
): ApiHandler<typeof getCompetitionRulesFileEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await optionalSession(prisma, request, now);

    const competition = await prisma.competition.findUnique({
      where: { slug: params.slug },
      select: {
        id: true,
        slug: true,
        status: true,
        organizerUnitId: true,
        rulesFileKey: true,
      },
    });

    if (competition === null) {
      throw new ApiError("NOT_FOUND");
    }

    await assertCanViewCompetition(prisma, competition, session);

    if (competition.rulesFileKey === null || competition.rulesFileKey.trim() === "") {
      throw new ApiError("NOT_FOUND");
    }

    const bytes = await deps.readRulesFile(competition.rulesFileKey);
    if (bytes === null) {
      throw new ApiError("NOT_FOUND");
    }

    const filename = sanitizePdfFilename(`${competition.slug}-rules.pdf`);
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "X-Content-Type-Options": "nosniff",
      },
    });
  };
}

/** API-181: Phục vụ ảnh bìa (banner) của cuộc thi. */
export function createGetCompetitionBannerHandler(
  deps: CompetitionDetailDeps,
): ApiHandler<typeof getCompetitionBannerEndpoint> {
  return async ({ params, request }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const session = await optionalSession(prisma, request, now);

    const competition = await prisma.competition.findUnique({
      where: { slug: params.slug },
      select: {
        id: true,
        slug: true,
        status: true,
        organizerUnitId: true,
        bannerFileKey: true,
      },
    });

    if (competition === null) throw new ApiError("NOT_FOUND");
    await assertCanViewCompetition(prisma, competition, session);
    if (typeof competition.bannerFileKey !== "string" || competition.bannerFileKey.trim() === "") {
      throw new ApiError("NOT_FOUND");
    }

    const bytes = await deps.readRulesFile(competition.bannerFileKey);
    if (bytes === null) throw new ApiError("NOT_FOUND");

    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": imageContentTypeFromKey(competition.bannerFileKey),
        "X-Content-Type-Options": "nosniff",
        // The same URL can be replaced or removed by the organizer at any time.
        "Cache-Control": "private, no-store",
      },
    });
  };
}

/** API-221: Phục vụ logo hoặc hình giải thưởng Ban tổ chức tải lên. */
export function createGetCompetitionAppearanceAssetHandler(
  deps: CompetitionDetailDeps,
): ApiHandler<typeof getCompetitionAppearanceAssetEndpoint> {
  return async ({ params, query, request }) => {
    const prisma = deps.prisma();
    const session = await optionalSession(prisma, request, deps.now());
    const competition = await prisma.competition.findUnique({
      where: { slug: params.slug },
      select: {
        id: true,
        slug: true,
        status: true,
        organizerUnitId: true,
        ...COMPETITION_APPEARANCE_SELECT,
      },
    });
    if (competition === null) throw new ApiError("NOT_FOUND");
    await assertCanViewCompetition(prisma, competition, session);
    const key = competition[APPEARANCE_ASSET_COLUMNS[params.asset]];
    const bytes = key === null ? null : await deps.readRulesFile(key);
    if (key === null || bytes === null) throw new ApiError("NOT_FOUND");
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": imageContentTypeFromKey(key),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control":
          query.v === fileVersion(key) ? "private, max-age=604800, immutable" : "private, no-store",
      },
    });
  };
}
