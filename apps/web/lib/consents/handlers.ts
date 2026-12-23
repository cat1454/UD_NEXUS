// Bộ xử lý API-151, API-152 (U04, QT12, T-187).
import { ApiError, REQUIRED_CONSENT_PURPOSE } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";

import type { ApiHandler } from "@/lib/api/route";
import { requireSession } from "@/lib/auth/guard";
import { getPrisma } from "@/lib/db";

import type { listMyConsentsEndpoint, withdrawConsentEndpoint } from "./endpoints";

export interface ConsentDeps {
  readonly prisma: () => PrismaClient;
  readonly now: () => Date;
}

const defaultDeps: ConsentDeps = { prisma: getPrisma, now: () => new Date() };

export function createListMyConsentsHandler(
  deps: ConsentDeps = defaultDeps,
): ApiHandler<typeof listMyConsentsEndpoint> {
  return async ({ request }) => {
    const prisma = deps.prisma();
    const { userId } = await requireSession(prisma, request, deps.now());
    const rows = await prisma.consentRecord.findMany({
      where: { userId },
      orderBy: [{ grantedAt: "desc" }, { id: "desc" }],
      select: { purpose: true, policyVersion: true, grantedAt: true, withdrawnAt: true },
    });
    return Response.json(
      rows.map((row) => ({
        purpose: row.purpose,
        termsVersion: row.policyVersion,
        grantedAt: row.grantedAt.toISOString(),
        withdrawnAt: row.withdrawnAt?.toISOString() ?? null,
      })),
      { headers: { "cache-control": "private, no-store" } },
    );
  };
}

export function createWithdrawConsentHandler(
  deps: ConsentDeps = defaultDeps,
): ApiHandler<typeof withdrawConsentEndpoint> {
  return async ({ request, params }) => {
    const prisma = deps.prisma();
    const now = deps.now();
    const { userId } = await requireSession(prisma, request, now);
    if (params.purpose === REQUIRED_CONSENT_PURPOSE) {
      throw new ApiError("CONFLICT", {
        message: "Mục đích này cần để dùng hệ thống nên không thu hồi riêng được.",
        hint: "Muốn dừng hoàn toàn, hãy gửi yêu cầu xóa tài khoản ở trang Quyền dữ liệu.",
      });
    }
    const { count } = await prisma.consentRecord.updateMany({
      where: { userId, purpose: params.purpose, withdrawnAt: null },
      data: { withdrawnAt: now },
    });
    if (count === 0) throw new ApiError("NOT_FOUND");
    return new Response(null, { status: 204 });
  };
}
