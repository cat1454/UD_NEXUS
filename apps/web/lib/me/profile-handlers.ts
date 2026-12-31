// Bộ xử lý API-06, API-07, API-09, API-10, API-12: Hồ sơ năng lực tự động tổng hợp (U03, QT10, QT11, T-050).
import { ApiError, DROP_AXES, STUDENT_SYSTEM_ROLE, type DropAxis } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";

import type { MeDeps } from "./handlers";
import type {
  createPblProjectEndpoint,
  deletePblProjectEndpoint,
  getMyProfileEndpoint,
  updateMyProfileEndpoint,
  updatePblProjectEndpoint,
  updateTakeawayCardVisibilityEndpoint,
} from "./profile-endpoints";

export type MeProfileDeps = Pick<MeDeps, "prisma" | "now">;

const NO_STORE = { "cache-control": "no-store" } as const;

const PBL_SELECT = {
  id: true,
  title: true,
  courseName: true,
  semester: true,
  year: true,
  summary: true,
  linkUrl: true,
  source: true,
  competitionId: true,
  isPublic: true,
  createdAt: true,
} as const;

const TAKEAWAY_SELECT = {
  id: true,
  roomId: true,
  prompt: true,
  ownStatement: true,
  pinnedPoints: true,
  isPublic: true,
  createdAt: true,
} as const;

async function requireStudent(deps: MeProfileDeps, request: Request): Promise<string> {
  const session = await requireSession(deps.prisma(), request, deps.now());
  if (session.user.systemRole !== STUDENT_SYSTEM_ROLE) throw new ApiError("FORBIDDEN");
  return session.user.id;
}

/** Cột JSONB tự do: chỉ giữ phần tử đúng dạng { alias, body }. */
function toPinnedPoints(value: unknown): { alias: string | null; body: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (typeof item !== "object" || item === null) return [];
    const { alias, body } = item as { alias?: unknown; body?: unknown };
    if (typeof body !== "string") return [];
    return [{ alias: typeof alias === "string" ? alias : null, body }];
  });
}

function serializePblProject(row: {
  id: string;
  title: string;
  courseName: string | null;
  semester: string | null;
  year: number | null;
  summary: string | null;
  linkUrl: string | null;
  source: string;
  competitionId: string | null;
  isPublic: boolean;
  createdAt: Date;
}) {
  return {
    projectId: row.id,
    title: row.title,
    course: row.courseName,
    semester: row.semester,
    year: row.year,
    summary: row.summary,
    linkUrl: row.linkUrl,
    source: row.source,
    competitionId: row.competitionId,
    isPublic: row.isPublic,
    createdAt: row.createdAt.toISOString(),
  };
}

function serializeTakeawayCard(row: {
  id: string;
  roomId: string | null;
  prompt: string;
  ownStatement: string;
  pinnedPoints: unknown;
  isPublic: boolean;
  createdAt: Date;
}) {
  return {
    takeawayCardId: row.id,
    roomId: row.roomId,
    prompt: row.prompt,
    ownStatement: row.ownStatement,
    pinnedPoints: toPinnedPoints(row.pinnedPoints),
    isPublic: row.isPublic,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Tổng hợp điểm 4 trục tư duy từ các phiên ghép đội cá nhân đã qua Cổng lọc (QT4, QT11):
 * primaryAxis = 2 điểm, secondaryAxis = 1 điểm; normalized chuẩn hóa 0–100 theo trục cao nhất.
 */
export function computeThinkingAxes(
  registrations: readonly { primaryAxis: string; secondaryAxis: string | null }[],
) {
  const totals: Record<DropAxis, { score: number; count: number }> = {
    TECH_DATA: { score: 0, count: 0 },
    BUSINESS_MODEL: { score: 0, count: 0 },
    PEOPLE_EXPERIENCE: { score: 0, count: 0 },
    OPERATIONS_POLICY: { score: 0, count: 0 },
  };
  const validAxes = new Set<string>(DROP_AXES);

  for (const reg of registrations) {
    if (validAxes.has(reg.primaryAxis)) {
      const entry = totals[reg.primaryAxis as DropAxis];
      entry.score += 2;
      entry.count += 1;
    }
    if (reg.secondaryAxis !== null && validAxes.has(reg.secondaryAxis)) {
      const entry = totals[reg.secondaryAxis as DropAxis];
      entry.score += 1;
      entry.count += 1;
    }
  }

  const maxScore = Math.max(...DROP_AXES.map((axis) => totals[axis].score));
  return {
    totalSessions: registrations.length,
    axes: DROP_AXES.map((axis) => {
      const { score, count } = totals[axis];
      return {
        axis,
        score,
        count,
        normalized: maxScore === 0 ? 0 : Math.round((score / maxScore) * 100),
      };
    }),
  };
}

/**
 * Kiểm tra thành viên có thuộc đội tại thời điểm công bố kết quả hay không:
 * tham gia trước hoặc đúng `publishedAt` và chưa rời đội trước/đúng `publishedAt`.
 */
export function isMemberAtPublication(
  membership: { readonly joinedAt: Date; readonly leftAt: Date | null },
  publishedAt: Date | null,
): boolean {
  if (publishedAt === null) return false;
  const publishedTime = publishedAt.getTime();
  return (
    membership.joinedAt.getTime() <= publishedTime &&
    (membership.leftAt === null || membership.leftAt.getTime() > publishedTime)
  );
}

const ACHIEVEMENT_OUTCOMES = ["AWARDED", "ADVANCED"] as const;

async function loadMyProfile(prisma: PrismaClient, userId: string) {
  const [user, achievements, pblProjects, takeawayCards, registrations, connections] =
    await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          email: true,
          schoolEmail: true,
          fullName: true,
          bio: true,
          systemRole: true,
          verificationStatus: true,
          accountStatus: true,
          studentCode: true,
          isReadyForTeam: true,
          thinkingAxesPublic: true,
          university: { select: { id: true, code: true, name: true } },
        },
      }),
      prisma.competitionResult.findMany({
        where: {
          status: "PUBLISHED",
          OR: [{ outcome: { in: [...ACHIEVEMENT_OUTCOMES] } }, { extraAwards: { some: {} } }],
          publishedAt: { not: null },
          team: { members: { some: { userId } } },
        },
        orderBy: [{ publishedAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          competitionId: true,
          roundId: true,
          teamId: true,
          outcome: true,
          awardTitle: true,
          publicSummary: true,
          certificateKey: true,
          publishedAt: true,
          extraAwards: {
            select: { id: true, title: true, createdAt: true },
            orderBy: { createdAt: "asc" },
          },
          competition: { select: { slug: true, title: true } },
          round: { select: { name: true } },
          team: {
            select: {
              name: true,
              members: { where: { userId }, select: { joinedAt: true, leftAt: true } },
            },
          },
        },
      }),
      prisma.pblProject.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: PBL_SELECT,
      }),
      prisma.takeawayCard.findMany({
        where: { userId },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: TAKEAWAY_SELECT,
      }),
      prisma.dropRegistration.findMany({
        where: { userId, filterStatus: "ACCEPTED", kind: "INDIVIDUAL" },
        select: { primaryAxis: true, secondaryAxis: true },
      }),
      prisma.feedConnection.findMany({
        where: {
          status: "REVEALED",
          revealByPoster: true,
          revealByCommenter: true,
          OR: [{ posterId: userId }, { commenterId: userId }],
        },
        orderBy: [{ revealedAt: "desc" }, { createdAt: "desc" }],
        select: {
          id: true,
          postId: true,
          posterId: true,
          revealedAt: true,
          poster: {
            select: {
              id: true,
              fullName: true,
              email: true,
              schoolEmail: true,
              university: { select: { id: true, code: true, name: true } },
            },
          },
          commenter: {
            select: {
              id: true,
              fullName: true,
              email: true,
              schoolEmail: true,
              university: { select: { id: true, code: true, name: true } },
            },
          },
        },
      }),
    ]);

  if (user === null) throw new ApiError("UNAUTHENTICATED");

  return {
    userId: user.id,
    email: user.email,
    schoolEmail: user.schoolEmail,
    displayName: user.fullName,
    bio: user.bio,
    systemRole: user.systemRole,
    verificationStatus: user.verificationStatus,
    accountStatus: user.accountStatus,
    studentCode: user.studentCode,
    university: user.university,
    readyForTeaming: user.isReadyForTeam,
    axisChartPublic: user.thinkingAxesPublic,
    achievements: achievements
      .filter((item) => item.team.members.some((m) => isMemberAtPublication(m, item.publishedAt)))
      .flatMap((row) => {
        const shared = {
          competitionId: row.competitionId,
          competitionSlug: row.competition.slug,
          competitionTitle: row.competition.title,
          roundId: row.roundId,
          roundName: row.round.name,
          teamId: row.teamId,
          teamName: row.team.name,
        };
        const main = {
          ...shared,
          resultId: row.id,
          outcome: row.outcome,
          awardTitle: row.awardTitle,
          publicSummary: row.publicSummary,
          certificateKey: row.certificateKey,
          publishedAt: row.publishedAt?.toISOString() ?? null,
        };
        const extras = row.extraAwards.map((award) => ({
          ...shared,
          resultId: award.id,
          outcome: "AWARDED",
          awardTitle: award.title,
          publicSummary: null,
          certificateKey: null,
          publishedAt: award.createdAt.toISOString(),
        }));
        // Đội dừng bước nhưng có giải phụ thì hồ sơ chỉ ghi giải phụ.
        const hasMain = ACHIEVEMENT_OUTCOMES.some((outcome) => outcome === row.outcome);
        return hasMain ? [main, ...extras] : extras;
      }),
    pblProjects: pblProjects.map(serializePblProject),
    takeawayCards: takeawayCards.map(serializeTakeawayCard),
    thinkingAxes: computeThinkingAxes(registrations),
    contacts: connections.map((conn) => {
      const peer = conn.posterId === userId ? conn.commenter : conn.poster;
      return {
        connectionId: conn.id,
        postId: conn.postId,
        userId: peer.id,
        displayName: peer.fullName,
        email: peer.schoolEmail ?? peer.email,
        university: peer.university,
        revealedAt: conn.revealedAt?.toISOString() ?? null,
      };
    }),
  };
}

export function createGetMyProfileHandler(
  deps: MeProfileDeps,
): ApiHandler<typeof getMyProfileEndpoint> {
  return async ({ request }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now());
    const profile = await loadMyProfile(prisma, session.user.id);
    return Response.json(profile, { headers: NO_STORE });
  };
}

export function createUpdateMyProfileHandler(
  deps: MeProfileDeps,
): ApiHandler<typeof updateMyProfileEndpoint> {
  return async ({ request, body }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now());
    const data: {
      fullName?: string;
      isReadyForTeam?: boolean;
      thinkingAxesPublic?: boolean;
      bio?: string | null;
    } = {};

    if (body.displayName !== undefined) data.fullName = body.displayName;
    if (body.readyForTeaming !== undefined) data.isReadyForTeam = body.readyForTeaming;
    if (body.axisChartPublic !== undefined) data.thinkingAxesPublic = body.axisChartPublic;
    if (body.bio !== undefined) data.bio = body.bio;

    if (Object.keys(data).length > 0) {
      await prisma.user.update({ where: { id: session.user.id }, data });
    }
    const profile = await loadMyProfile(prisma, session.user.id);
    return Response.json(profile, { headers: NO_STORE });
  };
}

export function createCreatePblProjectHandler(
  deps: MeProfileDeps,
): ApiHandler<typeof createPblProjectEndpoint> {
  return async ({ request, body }) => {
    const userId = await requireStudent(deps, request);
    const created = await deps.prisma().pblProject.create({
      data: {
        userId,
        title: body.title,
        courseName: body.course ?? null,
        semester: body.semester ?? null,
        year: body.year ?? null,
        summary: body.summary ?? null,
        linkUrl: body.linkUrl ?? null,
        isPublic: body.isPublic ?? false,
      },
      select: PBL_SELECT,
    });
    return Response.json(serializePblProject(created), { status: 201, headers: NO_STORE });
  };
}

export function createUpdatePblProjectHandler(
  deps: MeProfileDeps,
): ApiHandler<typeof updatePblProjectEndpoint> {
  return async ({ request, params, body }) => {
    const userId = await requireStudent(deps, request);
    const prisma = deps.prisma();
    const existing = await prisma.pblProject.findFirst({
      where: { id: params.projectId, userId },
      select: { id: true },
    });
    if (existing === null) throw new ApiError("NOT_FOUND");

    const data: {
      title?: string;
      courseName?: string | null;
      semester?: string | null;
      year?: number | null;
      summary?: string | null;
      linkUrl?: string | null;
      isPublic?: boolean;
    } = {};

    if (body.title !== undefined) data.title = body.title;
    if (body.course !== undefined) data.courseName = body.course;
    if (body.semester !== undefined) data.semester = body.semester;
    if (body.year !== undefined) data.year = body.year;
    if (body.summary !== undefined) data.summary = body.summary;
    if (body.linkUrl !== undefined) data.linkUrl = body.linkUrl;
    if (body.isPublic !== undefined) data.isPublic = body.isPublic;

    const updated =
      Object.keys(data).length > 0
        ? await prisma.pblProject.update({
            where: { id: existing.id },
            data,
            select: PBL_SELECT,
          })
        : await prisma.pblProject.findUniqueOrThrow({
            where: { id: existing.id },
            select: PBL_SELECT,
          });

    return Response.json(serializePblProject(updated), { headers: NO_STORE });
  };
}

export function createDeletePblProjectHandler(
  deps: MeProfileDeps,
): ApiHandler<typeof deletePblProjectEndpoint> {
  return async ({ request, params }) => {
    const userId = await requireStudent(deps, request);
    const deleted = await deps.prisma().pblProject.deleteMany({
      where: { id: params.projectId, userId },
    });
    if (deleted.count === 0) throw new ApiError("NOT_FOUND");
    return new Response(null, { status: 204, headers: NO_STORE });
  };
}

export function createUpdateTakeawayCardVisibilityHandler(
  deps: MeProfileDeps,
): ApiHandler<typeof updateTakeawayCardVisibilityEndpoint> {
  return async ({ request, params, body }) => {
    const userId = await requireStudent(deps, request);
    const prisma = deps.prisma();
    const existing = await prisma.takeawayCard.findFirst({
      where: { id: params.cardId, userId },
      select: { id: true },
    });
    if (existing === null) throw new ApiError("NOT_FOUND");

    const updated = await prisma.takeawayCard.update({
      where: { id: existing.id },
      data: { isPublic: body.isPublic },
      select: TAKEAWAY_SELECT,
    });
    return Response.json(serializeTakeawayCard(updated), { headers: NO_STORE });
  };
}
