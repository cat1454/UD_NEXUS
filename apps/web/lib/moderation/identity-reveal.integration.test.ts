import { appendAuditLog, verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { createRevealModerationIdentityRoute } from "./identity-reveal-handler";

const NOW = new Date("2026-12-20T01:00:00.000Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t095");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

describe("API-124 PostgreSQL integration", () => {
  it("ghi audit trong giao dịch READ COMMITTED và xác nhận chuỗi", async () => {
    const factories = createTestFactories(db.prisma);
    const admin = await factories.user({ systemRole: "ADMIN" });
    const reporter = await factories.user();
    const target = await factories.user();
    const report = await db.prisma.moderationReport.create({
      data: {
        reporterId: reporter.id,
        targetUserId: target.id,
        targetId: target.id,
        targetType: "FEED_POST",
        reasonCode: "OTHER",
        evidenceSnapshot: {},
      },
    });
    const session = await createSession(db.prisma, {
      userId: admin.id,
      systemRole: admin.systemRole,
      userAgent: "vitest-t095",
      now: NOW,
    });
    let isolation = "";
    const handler = createRevealModerationIdentityRoute({
      prisma: () => db.prisma,
      now: () => NOW,
      recordAudit: async (tx, entry) => {
        const levels = await tx.$queryRaw<
          { transaction_isolation: string }[]
        >`SHOW transaction_isolation`;
        isolation = levels[0]?.transaction_isolation ?? "";
        return appendAuditLog(tx, entry);
      },
    });
    const response = await handler(
      new Request(`http://localhost:3000/api/v1/moderation/reports/${report.id}/identity-reveal`, {
        method: "POST",
        headers: {
          cookie: `${SESSION_COOKIE}=${session.token}`,
          [CSRF_HEADER]: deriveCsrfToken(session.token),
          "content-type": "application/json",
        },
        body: JSON.stringify({ reason: "  Xử lý báo cáo  " }),
      }),
      { params: Promise.resolve({ reportId: report.id }) },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ userId: target.id });
    expect(isolation).toBe("read committed");
    const records = await db.prisma.auditLog.findMany({ where: { action: "IDENTITY_VIEWED" } });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      actorId: admin.id,
      targetId: report.id,
      reason: "Xử lý báo cáo",
      beforeData: null,
      afterData: null,
    });
    expect(await verifyAuditLogIntegrity(db.prisma)).toMatchObject({ valid: true });
  });
});
