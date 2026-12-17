import { ApiError, RATE_LIMIT_RULES } from "@ud-nexus/core";
import {
  createDropMessageReport,
  createSavedConnectionMessageReport,
  type PrismaClient,
} from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { enforceRateLimit, type RateLimiter } from "@/lib/security/rate-limit";

import type { createReportEndpoint } from "./endpoint";

export interface ReportDeps {
  readonly prisma: () => PrismaClient;
  readonly limiter: () => RateLimiter;
  readonly now: () => Date;
}

export function createReportHandler(deps: ReportDeps): ApiHandler<typeof createReportEndpoint> {
  return async ({ request, body, correlationId }) => {
    const prisma = deps.prisma();
    const session = await requireSession(prisma, request, deps.now(), { requireActive: true });
    await enforceRateLimit(
      deps.limiter(),
      RATE_LIMIT_RULES.report,
      `user:${session.user.id}`,
      correlationId,
    );

    // Các target ngoài phần dữ liệu hiện có nhận cùng NOT_FOUND để không tiết lộ sự tồn tại.
    const createReport =
      body.targetType === "DROP_MESSAGE"
        ? createDropMessageReport
        : body.targetType === "SAVED_CONNECTION_MESSAGE"
          ? createSavedConnectionMessageReport
          : null;
    if (createReport === null) throw new ApiError("NOT_FOUND");

    const result = await createReport(prisma, {
      reporterId: session.user.id,
      targetId: body.targetId,
      reasonCode: body.reason,
      detail: body.note?.trim() || null,
    });
    if (result.kind === "NOT_FOUND") throw new ApiError("NOT_FOUND");
    if (result.kind === "DUPLICATE") throw new ApiError("REPORT_DUPLICATE");
    return Response.json({ id: result.id, status: result.status }, { status: 201 });
  };
}
