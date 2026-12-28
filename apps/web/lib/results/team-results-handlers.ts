import { assertFeedWriter } from "@ud-nexus/core";
import { publishIdea } from "@/lib/feed/handlers";
import { ApiError } from "@ud-nexus/core";
import { appendAuditLog, toAuditCorrelationId, type Prisma, type PrismaClient } from "@ud-nexus/db";

import type { Endpoint } from "@/lib/api/endpoint";
import { apiRoute, type ApiHandler, type RouteHandlerContext } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";
import { lockTeamForUpdate } from "@/lib/locks/team";

import { isCertificateAvailable, readCertificatePng } from "./certificate-storage";
import {
  getTeamCertificateEndpoint,
  getTeamResultsEndpoint,
  privateResultsResponse,
  savedPostChoiceResponse,
  setTeamPostChoiceEndpoint,
} from "./team-results-endpoints";

async function requireTeamMember(db: Prisma.TransactionClient, teamId: string, userId: string) {
  const member = await db.teamMember.findFirst({
    where: { teamId, userId, leftAt: null },
    select: { competitionId: true, role: true },
  });
  if (member === null) throw new ApiError("NOT_FOUND");
  return member;
}

function publishedScope(teamId: string, competitionId: string): Prisma.CompetitionResultWhereInput {
  return { teamId, competitionId, round: { competitionId }, status: "PUBLISHED" };
}

function privateRoute<E extends Endpoint>(endpoint: E, handler: ApiHandler<E>) {
  const route = apiRoute(endpoint, handler);
  return async (request: Request, context?: RouteHandlerContext) => {
    const response = await route(request, context);
    response.headers.set("cache-control", "private, no-store");
    return response;
  };
}

export function teamResultsRoutes(
  prisma: () => PrismaClient = getPrisma,
  clock = () => new Date(),
) {
  const list = privateRoute(
    getTeamResultsEndpoint,
    async ({ params: { teamId }, request, correlationId }) => {
      const db = prisma();
      const { userId } = await requireSession(db, request, clock());
      // U10 dùng thành viên đang hoạt động như API-22. T-065 dùng lịch sử cho thành tích/thông báo.
      const rows = await db.$transaction(
        async (tx) => {
          const { competitionId } = await requireTeamMember(tx, teamId, userId);
          return tx.competitionResult.findMany({
            where: publishedScope(teamId, competitionId),
            orderBy: { round: { seq: "desc" } },
            select: {
              id: true,
              roundId: true,
              outcome: true,
              awardTitle: true,
              extraAwards: { select: { title: true }, orderBy: { createdAt: "asc" } },
              medal: true,
              councilComment: true,
              postChoice: true,
              certificateKey: true,
            },
          });
        },
        { isolationLevel: "RepeatableRead" },
      );
      if (rows.length === 0) throw new ApiError("RESULTS_NOT_PUBLISHED");

      const results = await Promise.all(
        rows.map(async ({ id, certificateKey, postChoice, extraAwards, ...result }) => ({
          resultId: id,
          ...result,
          extraAwards: extraAwards.map(({ title }) => title),
          certificateAvailable:
            result.outcome === "AWARDED" &&
            certificateKey !== null &&
            (await isCertificateAvailable(certificateKey, correlationId)),
          postChoice: postChoice === "NONE" ? null : postChoice,
        })),
      );
      return Response.json(privateResultsResponse.parse(results));
    },
  );

  const choose = privateRoute(
    setTeamPostChoiceEndpoint,
    async ({ params: { teamId, resultId }, request, body, correlationId }) => {
      const db = prisma();
      const { userId, user } = await requireSession(db, request, clock());
      const saved = await db.$transaction(async (tx) => {
        // Cùng khóa với luồng đổi trưởng nhóm/rời đội và các yêu cầu chọn đồng thời.
        await lockTeamForUpdate(tx, teamId);
        const member = await requireTeamMember(tx, teamId, userId);
        const result = await tx.competitionResult.findFirst({
          where: { id: resultId, ...publishedScope(teamId, member.competitionId) },
          select: { id: true, outcome: true, postChoice: true },
        });
        if (result === null) throw new ApiError("NOT_FOUND");
        if (member.role !== "LEADER") throw new ApiError("NOT_TEAM_LEADER");
        if (result.outcome !== "ELIMINATED" || result.postChoice !== "NONE") {
          throw new ApiError("CONFLICT", {
            message: "Chỉ đội dừng bước chưa xác nhận mới được lựa chọn hậu cuộc thi.",
            hint: "Tải lại kết quả để xem trạng thái và lựa chọn của đội.",
          });
        }
        if (body.postChoice === "POST_TO_FEED") {
          if (user.systemRole !== "STUDENT") throw new ApiError("FORBIDDEN");
          assertFeedWriter(user, clock());
          await publishIdea(
            tx,
            {
              authorId: userId,
              competitionId: member.competitionId,
              content: body.content,
              source: "ELIMINATED_TEAM",
            },
            clock,
          );
        }

        await tx.competitionResult.update({
          where: { id: result.id },
          data: { postChoice: body.postChoice },
        });
        await appendAuditLog(tx, {
          actorId: userId,
          actorRole: member.role,
          action: "RESULT_POST_CHOICE_SET",
          targetType: "COMPETITION_RESULT",
          targetId: result.id,
          beforeData: { postChoice: result.postChoice },
          afterData: { postChoice: body.postChoice },
          correlationId: toAuditCorrelationId(correlationId),
          createdAt: clock(),
        });
        return savedPostChoiceResponse.parse({ postChoice: body.postChoice });
      });
      return Response.json(saved);
    },
  );

  const certificate = privateRoute(
    getTeamCertificateEndpoint,
    async ({ params: { teamId, resultId }, request }) => {
      const db = prisma();
      const { userId } = await requireSession(db, request, clock());
      const result = await db.$transaction(
        async (tx) => {
          const { competitionId } = await requireTeamMember(tx, teamId, userId);
          return tx.competitionResult.findFirst({
            where: { id: resultId, ...publishedScope(teamId, competitionId), outcome: "AWARDED" },
            select: { certificateKey: true },
          });
        },
        { isolationLevel: "RepeatableRead" },
      );
      if (!result?.certificateKey) throw new ApiError("NOT_FOUND");

      const bytes = await readCertificatePng(result.certificateKey, "full");
      if (bytes === null) throw new ApiError("NOT_FOUND");

      return new Response(bytes, {
        headers: {
          "content-type": "image/png",
          "content-disposition": 'attachment; filename="chung-nhan.png"',
          "x-content-type-options": "nosniff",
        },
      });
    },
  );

  return { list, choose, certificate };
}
