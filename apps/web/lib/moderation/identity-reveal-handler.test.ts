import type { ErrorBody } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { apiEndpoints } from "@/lib/api/endpoints";
import { buildOpenApiDocument } from "@/lib/api/openapi";
import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, deriveCsrfToken, hashToken } from "@/lib/auth/session";

import { createRevealModerationIdentityHandler } from "./identity-reveal-handler";
import { revealModerationIdentityEndpoint } from "./identity-reveal-endpoint";

const NOW = new Date("2026-12-20T01:00:00.000Z");
const ADMIN_ID = "0193b000-0000-7000-8000-000000000001";
const REPORT_ID = "0193b000-0000-7000-8000-000000000002";
const TARGET_ID = "0193b000-0000-7000-8000-000000000003";
const SESSION_TOKEN = "test-session-token-admin-0123456789abcdef";
const CSRF_TOKEN = deriveCsrfToken(SESSION_TOKEN);

function makeSession(systemRole: "ADMIN" | "STAFF" | "STUDENT" = "ADMIN", suspended = false) {
  return {
    id: "0193b000-0000-7000-8000-000000000900",
    userId: ADMIN_ID,
    tokenHash: hashToken(SESSION_TOKEN),
    csrfSecretHash: hashToken(CSRF_TOKEN),
    idleTimeoutMinutes: 30,
    lastSeenAt: NOW,
    expiresAt: new Date(NOW.getTime() + 30 * 60_000),
    absoluteExpiresAt: new Date(NOW.getTime() + 12 * 60 * 60_000),
    revokedAt: null,
    revokedReason: null,
    ipAddress: null,
    userAgent: null,
    createdAt: NOW,
    user: {
      id: ADMIN_ID,
      email: "admin@udn.vn",
      schoolEmail: null,
      fullName: "Quản trị viên ĐHĐN",
      authProvider: "GOOGLE",
      providerSubject: "admin-sub",
      systemRole,
      universityId: null,
      studentCode: null,
      verificationStatus: "MANUALLY_VERIFIED",
      verifiedById: null,
      verifiedAt: NOW,
      accountStatus: suspended ? "SUSPENDED" : "ACTIVE",
      anonRestrictedUntil: null,
      isReadyForTeam: false,
      thinkingAxesPublic: false,
      anonymizedAt: null,
      bio: null,
      updatedAt: NOW,
    },
  };
}

function makeDeps(
  options: {
    readonly session?: ReturnType<typeof makeSession> | null;
    readonly report?: unknown;
  } = {},
) {
  const session = options.session === undefined ? makeSession() : options.session;
  const report =
    options.report === undefined
      ? {
          id: REPORT_ID,
          targetUser: {
            id: TARGET_ID,
            fullName: "Nguyễn Minh An",
            university: { name: "Đại học Đà Nẵng" },
          },
        }
      : options.report;
  const audit = vi.fn().mockResolvedValue(undefined);
  const findUnique = vi.fn().mockResolvedValue(report);
  const tx = { moderationReport: { findUnique } };
  const prisma = {
    authSession: {
      findUnique: vi.fn().mockResolvedValue(session),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
    $transaction: (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  } as unknown as PrismaClient;
  return {
    deps: { prisma: () => prisma, now: () => NOW, recordAudit: audit },
    audit,
    findUnique,
  };
}

function post(body: unknown, reportId = REPORT_ID) {
  return new Request(
    `http://localhost:3000/api/v1/moderation/reports/${reportId}/identity-reveal`,
    {
      method: "POST",
      headers: {
        cookie: `${SESSION_COOKIE}=${SESSION_TOKEN}`,
        [CSRF_HEADER]: CSRF_TOKEN,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    },
  );
}

async function errorBody(response: Response): Promise<ErrorBody> {
  return (await response.json()) as ErrorBody;
}

describe("API-124 POST /moderation/reports/{reportId}/identity-reveal", () => {
  it("đăng ký đúng hợp đồng OpenAPI", () => {
    const operation =
      buildOpenApiDocument(apiEndpoints).paths?.[
        "/api/v1/moderation/reports/{reportId}/identity-reveal"
      ]?.post;
    expect(operation?.operationId).toBe("API-124");
  });

  it("yêu cầu reason, ghi IDENTITY_VIEWED trước khi trả danh tính", async () => {
    const { deps, audit } = makeDeps();
    const handler = apiRoute(
      revealModerationIdentityEndpoint,
      createRevealModerationIdentityHandler(deps),
    );

    const response = await handler(post({ reason: "Đối chiếu báo cáo vi phạm" }), {
      params: Promise.resolve({ reportId: REPORT_ID }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      userId: TARGET_ID,
      displayName: "Nguyễn Minh An",
      university: "Đại học Đà Nẵng",
    });
    expect(audit).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        actorId: ADMIN_ID,
        action: "IDENTITY_VIEWED",
        targetType: "MODERATION_REPORT",
        targetId: REPORT_ID,
        reason: "Đối chiếu báo cáo vi phạm",
      }),
    );
    expect(audit.mock.calls[0]?.[1]).not.toHaveProperty("beforeData");
    expect(audit.mock.calls[0]?.[1]).not.toHaveProperty("afterData");
  });

  it("từ chối reason rỗng và không đọc danh tính", async () => {
    const { deps, audit, findUnique } = makeDeps();
    const handler = apiRoute(
      revealModerationIdentityEndpoint,
      createRevealModerationIdentityHandler(deps),
    );
    const response = await handler(post({ reason: "  " }), {
      params: Promise.resolve({ reportId: REPORT_ID }),
    });
    expect(response.status).toBe(400);
    expect((await errorBody(response)).errorCode).toBe("VALIDATION_ERROR");
    expect(findUnique).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it.each(["STUDENT", "STAFF"] as const)("chặn role %s trước khi đọc dữ liệu", async (role) => {
    const { deps, audit, findUnique } = makeDeps({ session: makeSession(role) });
    const handler = apiRoute(
      revealModerationIdentityEndpoint,
      createRevealModerationIdentityHandler(deps),
    );
    const response = await handler(post({ reason: "Rà soát" }), {
      params: Promise.resolve({ reportId: REPORT_ID }),
    });
    expect(response.status).toBe(403);
    expect((await errorBody(response)).errorCode).toBe("FORBIDDEN");
    expect(findUnique).not.toHaveBeenCalled();
    expect(audit).not.toHaveBeenCalled();
  });

  it("trả 404 cho báo cáo không tồn tại và không ghi audit", async () => {
    const { deps, audit } = makeDeps({ report: null });
    const handler = apiRoute(
      revealModerationIdentityEndpoint,
      createRevealModerationIdentityHandler(deps),
    );
    const response = await handler(post({ reason: "Rà soát" }), {
      params: Promise.resolve({ reportId: REPORT_ID }),
    });
    expect(response.status).toBe(404);
    expect(audit).not.toHaveBeenCalled();
  });
});
