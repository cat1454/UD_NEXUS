// Bộ xử lý API-104 (B09, QT10, T-065). Dịch vụ ghi dùng chung với Worker nằm ở
// @ud-nexus/results-publisher; ở đây chỉ xác thực, kiểm quyền BTC của đúng đơn vị và chống gửi trùng.
import { ApiError, assertAccess, type Principal } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import {
  findRoundScope,
  requestResultsPublish,
  type PublisherDeps,
} from "@ud-nexus/results-publisher";

import { runIdempotent, type IdempotencyRedis } from "@/lib/api/idempotency";
import type { ApiHandler } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";

import type { publishRoundResultsEndpoint } from "./endpoints";

const BTC_ROLES = ["LEAD", "COLLABORATOR"] as const;

export interface PublishResultsDeps {
  readonly prisma: () => PrismaClient;
  readonly redis: () => IdempotencyRedis;
  readonly now: () => Date;
  readonly publisher?: PublisherDeps;
}

function organizerRole(principal: Principal, organizerUnitId: string): string {
  const grant = principal.grants.organizerUnits.find(
    (item) => item.organizerUnitId === organizerUnitId,
  );
  return grant?.role ?? "BTC";
}

export function createPublishResultsHandler(
  deps: PublishResultsDeps,
): ApiHandler<typeof publishRoundResultsEndpoint> {
  return async ({ params, body, request, correlationId }) => {
    const prisma = deps.prisma();
    const { session, principal } = await requirePrincipal(prisma, request, deps.now());
    const scope = await findRoundScope(prisma, params.roundId);
    if (scope === null) throw new ApiError("NOT_FOUND");
    // Người ngoài đơn vị nhận 404 để không lộ vòng thi; thành viên không đủ vai trò nhận 403.
    assertAccess(principal, {
      scope: "competition",
      competition: { id: scope.competitionId, organizerUnitId: scope.organizerUnitId },
      roles: BTC_ROLES,
    });

    const publishAt = body?.publishAt === undefined ? null : new Date(body.publishAt);
    return runIdempotent(
      {
        redis: deps.redis(),
        request,
        userId: session.user.id,
        fingerprint: { roundId: params.roundId, publishAt: publishAt?.toISOString() ?? null },
        onRedisError: () =>
          console.warn(JSON.stringify({ event: "results.idempotency_unavailable", correlationId })),
      },
      async () => {
        const result = await requestResultsPublish(
          prisma,
          {
            roundId: params.roundId,
            actorId: session.user.id,
            actorRole: organizerRole(principal, scope.organizerUnitId),
            publishAt,
            now: deps.now(),
            correlationId,
          },
          deps.publisher ?? {},
        );
        return result.status === "PUBLISHED"
          ? Response.json({
              status: result.status,
              roundId: result.roundId,
              publishedAt: result.publishedAt.toISOString(),
              resultCount: result.resultCount,
            })
          : Response.json(
              {
                status: result.status,
                roundId: result.roundId,
                publishAt: result.publishAt.toISOString(),
              },
              { status: 202 },
            );
      },
    );
  };
}
