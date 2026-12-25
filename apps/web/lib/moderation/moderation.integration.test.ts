import { verifyAuditLogIntegrity } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { apiRoute } from "@/lib/api/route";
import {
  CSRF_HEADER,
  SESSION_COOKIE,
  createSession,
  deriveCsrfToken,
  hashToken,
} from "@/lib/auth/session";

import {
  decideModerationAppealEndpoint,
  listModerationAppealsEndpoint,
  listModerationReportsEndpoint,
  resolveModerationReportEndpoint,
} from "./endpoints";
import {
  createDecideModerationAppealHandler,
  createListModerationAppealsHandler,
  createListModerationReportsHandler,
  createResolveModerationReportHandler,
} from "./handlers";
import type { ModerationDeps } from "./deps";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let admin: { id: string; systemRole: string };
let adminHeaders: HeadersInit;
let publishSuspended: ReturnType<typeof vi.fn<(userId: string) => Promise<void>>>;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t102moderation");
  factories = createTestFactories(db.prisma);
}, 120_000);

beforeEach(async () => {
  await db.reset();
  admin = await factories.user({ systemRole: "ADMIN", verificationStatus: "MANUALLY_VERIFIED" });
  adminHeaders = await headersFor(admin);
  publishSuspended = vi.fn<(userId: string) => Promise<void>>().mockResolvedValue(undefined);
});

afterAll(async () => {
  await db?.drop();
});

async function headersFor(user: { id: string; systemRole: string }): Promise<HeadersInit> {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t102-moderation",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

function routes(overrides: Partial<ModerationDeps> = {}) {
  const deps: ModerationDeps = {
    prisma: () => db.prisma,
    now: () => NOW,
    publishSuspended,
    logger: { error: () => undefined },
    ...overrides,
  };
  return {
    listReports: apiRoute(listModerationReportsEndpoint, createListModerationReportsHandler(deps)),
    resolveReport: apiRoute(
      resolveModerationReportEndpoint,
      createResolveModerationReportHandler(deps),
    ),
    listAppeals: apiRoute(listModerationAppealsEndpoint, createListModerationAppealsHandler(deps)),
    decideAppeal: apiRoute(
      decideModerationAppealEndpoint,
      createDecideModerationAppealHandler(deps),
    ),
  };
}

async function createPost(
  authorId: string,
  status: "VISIBLE" | "AUTO_HIDDEN" | "REMOVED" = "AUTO_HIDDEN",
) {
  return db.prisma.feedPost.create({
    data: { authorId, body: "Nội dung cần kiểm duyệt", status },
  });
}

async function createReport(
  targetUserId: string,
  targetId: string,
  reporter?: { id: string },
  status: "OPEN" | "AUTO_HIDDEN" = "AUTO_HIDDEN",
  detail: string | null = null,
) {
  const reporterUser = reporter ?? (await factories.user({ systemRole: "STUDENT" }));
  return db.prisma.moderationReport.create({
    data: {
      reporterId: reporterUser.id,
      targetType: "FEED_POST",
      targetId,
      targetUserId,
      reasonCode: "SPAM",
      detail,
      evidenceSnapshot: { body: "Nội dung cần kiểm duyệt", alias: "Bí danh A" },
      status,
    },
  });
}

async function priorViolation(
  userId: string,
  level: "WARNING" | "ANON_RESTRICT_7D" | "ACCOUNT_LOCK",
  appealStatus?: "ACCEPTED" | "REJECTED" | "PENDING",
) {
  const post = await createPost(userId, "REMOVED");
  const report = await createReport(userId, post.id, undefined, "OPEN");
  await db.prisma.moderationReport.update({
    where: { id: report.id },
    data: { status: "RESOLVED_VIOLATION", resolvedAt: NOW },
  });
  const sanction = await db.prisma.sanction.create({
    data: {
      userId,
      reportId: report.id,
      level,
      reason: "Vi phạm đã xác nhận",
      startsAt: new Date(NOW.getTime() - 1000),
      endsAt:
        level === "ANON_RESTRICT_7D"
          ? new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000 - 1000)
          : null,
      issuedById: admin.id,
    },
  });
  if (appealStatus !== undefined) {
    await db.prisma.appeal.create({
      data: {
        sanctionId: sanction.id,
        userId,
        statement: "Đề nghị xem xét lại.",
        status: appealStatus,
        ...(appealStatus === "PENDING"
          ? {}
          : { decidedById: admin.id, decisionNote: "Đã xử lý", decidedAt: NOW }),
      },
    });
    if (appealStatus === "ACCEPTED") {
      await db.prisma.sanction.update({ where: { id: sanction.id }, data: { revokedAt: NOW } });
    }
  }
  return sanction;
}

function resolveRequest(reportId: string, body: unknown) {
  return [
    new Request(`${ORIGIN}/api/v1/moderation/reports/${reportId}/resolve`, {
      method: "POST",
      headers: adminHeaders,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ reportId }) },
  ] as const;
}

function appealRequest(appealId: string, body: unknown) {
  return [
    new Request(`${ORIGIN}/api/v1/moderation/appeals/${appealId}`, {
      method: "PATCH",
      headers: adminHeaders,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ appealId }) },
  ] as const;
}

describe("PostgreSQL integration — API-123/125/126 moderation", () => {
  it("lists one anonymous queue item per target, filters and paginates without user identity", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    const post = await createPost(target.id);
    await createReport(target.id, post.id);
    await createReport(target.id, post.id);
    await createReport(target.id, post.id, undefined, "AUTO_HIDDEN", "Lặp nội dung");

    const response = await routes().listReports(
      new Request(
        `${ORIGIN}/api/v1/moderation/reports?status=AUTO_HIDDEN&targetType=FEED_POST&page=1&size=1`,
        {
          headers: adminHeaders,
        },
      ),
    );
    const body = await response.text();
    expect(response.status).toBe(200);
    expect(body).not.toContain(target.id);
    expect(body).not.toContain(target.email);
    expect(JSON.parse(body)).toMatchObject({
      data: [
        {
          targetId: post.id,
          status: "AUTO_HIDDEN",
          reportCount: 3,
          reasons: [
            { code: "SPAM", detail: null },
            { code: "SPAM", detail: "Lặp nội dung" },
          ],
        },
      ],
      meta: { page: 1, size: 1, total: 1, totalPages: 1 },
    });
  });

  it("dismisses every active report for a target and restores an auto-hidden post atomically", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    const post = await createPost(target.id);
    const first = await createReport(target.id, post.id);
    await createReport(target.id, post.id);

    const response = await routes().resolveReport(
      ...resolveRequest(first.id, { verdict: "DISMISS" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      verdict: "DISMISS",
      resolvedReportCount: 2,
      sanctionLevel: null,
    });
    expect(
      await db.prisma.moderationReport.count({
        where: { targetId: post.id, status: "RESOLVED_DISMISSED" },
      }),
    ).toBe(2);
    expect((await db.prisma.feedPost.findUniqueOrThrow({ where: { id: post.id } })).status).toBe(
      "VISIBLE",
    );
    expect(await db.prisma.sanction.count({ where: { userId: target.id } })).toBe(0);
    expect(
      await db.prisma.auditLog.count({ where: { action: "MODERATION_REPORT_RESOLVED" } }),
    ).toBe(1);
  });

  it("enforces the sanction ladder, skips accepted appeals, and saturates at ACCOUNT_LOCK", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    await priorViolation(target.id, "WARNING", "ACCEPTED");
    await priorViolation(target.id, "WARNING", "REJECTED");
    const post = await createPost(target.id);
    const report = await createReport(target.id, post.id);
    await createReport(target.id, post.id);
    const invalid = await routes().resolveReport(
      ...resolveRequest(report.id, {
        verdict: "VIOLATION",
        sanctionLevel: "ACCOUNT_LOCK",
        note: "Vi phạm đã xác nhận",
      }),
    );
    expect(invalid.status).toBe(409);

    const restricted = await routes().resolveReport(
      ...resolveRequest(report.id, {
        verdict: "VIOLATION",
        sanctionLevel: "ANON_RESTRICT_7D",
        note: "Vi phạm đã xác nhận",
      }),
    );
    expect(restricted.status).toBe(200);
    expect(
      await db.prisma.moderationReport.count({
        where: { targetId: post.id, status: "RESOLVED_VIOLATION" },
      }),
    ).toBe(2);
    expect(await db.prisma.sanction.count({ where: { userId: target.id } })).toBe(3);
    expect(
      await db.prisma.sanction.findFirstOrThrow({ where: { reportId: report.id } }),
    ).toMatchObject({
      level: "ANON_RESTRICT_7D",
      endsAt: new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000),
    });

    for (let i = 0; i < 2; i += 1) {
      const nextPost = await createPost(target.id);
      const nextReport = await createReport(target.id, nextPost.id);
      const response = await routes().resolveReport(
        ...resolveRequest(nextReport.id, {
          verdict: "VIOLATION",
          sanctionLevel: "ACCOUNT_LOCK",
          note: "Vi phạm đã xác nhận",
        }),
      );
      expect(response.status).toBe(200);
    }
    expect(
      await db.prisma.sanction.count({ where: { userId: target.id, level: "ACCOUNT_LOCK" } }),
    ).toBe(2);
  });

  it("applies account-lock revocation and publishes only after commit", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    await priorViolation(target.id, "WARNING", "REJECTED");
    await priorViolation(target.id, "ANON_RESTRICT_7D", "REJECTED");
    const session = await createSession(db.prisma, {
      userId: target.id,
      systemRole: "STUDENT",
      userAgent: "victim-session",
      now: NOW,
    });
    const post = await createPost(target.id);
    const report = await createReport(target.id, post.id);
    const response = await routes().resolveReport(
      ...resolveRequest(report.id, {
        verdict: "VIOLATION",
        sanctionLevel: "ACCOUNT_LOCK",
        note: "Vi phạm đã xác nhận",
      }),
    );
    expect(response.status).toBe(200);
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: target.id } })).toMatchObject({
      accountStatus: "SUSPENDED",
    });
    expect(
      await db.prisma.authSession.findUniqueOrThrow({
        where: { tokenHash: hashToken(session.token) },
      }),
    ).toMatchObject({
      revokedReason: "ACCOUNT_LOCKED",
    });
    expect(publishSuspended).toHaveBeenCalledWith(target.id);
    expect(await verifyAuditLogIntegrity(db.prisma)).toMatchObject({ valid: true });
  });

  it("returns 200 and keeps the committed account lock when publishing to Realtime fails", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    await priorViolation(target.id, "WARNING", "REJECTED");
    await priorViolation(target.id, "ANON_RESTRICT_7D", "REJECTED");
    const session = await createSession(db.prisma, {
      userId: target.id,
      systemRole: "STUDENT",
      userAgent: "victim-session-redis-down",
      now: NOW,
    });
    const post = await createPost(target.id);
    const report = await createReport(target.id, post.id);
    const publishError = new Error("redis unavailable");
    publishSuspended.mockRejectedValueOnce(publishError);
    const logError = vi.fn<ModerationDeps["logger"]["error"]>();

    const response = await routes({ logger: { error: logError } }).resolveReport(
      ...resolveRequest(report.id, {
        verdict: "VIOLATION",
        sanctionLevel: "ACCOUNT_LOCK",
        note: "Vi phạm đã xác nhận",
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      reportId: report.id,
      sanctionLevel: "ACCOUNT_LOCK",
    });
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: target.id } })).toMatchObject({
      accountStatus: "SUSPENDED",
    });
    expect(
      await db.prisma.authSession.findUniqueOrThrow({
        where: { tokenHash: hashToken(session.token) },
      }),
    ).toMatchObject({ revokedReason: "ACCOUNT_LOCKED" });
    expect(publishSuspended).toHaveBeenCalledWith(target.id);
    expect(logError).toHaveBeenCalledTimes(1);
    const context = logError.mock.calls[0]![1];
    expect(context.error).toBe(publishError);
    expect(context.correlationId).toBe(response.headers.get("x-correlation-id"));
  });

  it("preserves an active account lock when a stale report adds a lower sanction", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    await priorViolation(target.id, "WARNING", "ACCEPTED");
    await priorViolation(target.id, "ANON_RESTRICT_7D", "ACCEPTED");
    await priorViolation(target.id, "ACCOUNT_LOCK", "REJECTED");
    await db.prisma.user.update({
      where: { id: target.id },
      data: { accountStatus: "SUSPENDED" },
    });
    const session = await createSession(db.prisma, {
      userId: target.id,
      systemRole: "STUDENT",
      userAgent: "locked-victim-session",
      now: NOW,
    });
    await db.prisma.authSession.updateMany({
      where: { tokenHash: hashToken(session.token) },
      data: { revokedAt: NOW, revokedReason: "ACCOUNT_LOCKED" },
    });

    const post = await createPost(target.id);
    const report = await createReport(target.id, post.id);
    const response = await routes().resolveReport(
      ...resolveRequest(report.id, {
        verdict: "VIOLATION",
        sanctionLevel: "ANON_RESTRICT_7D",
        note: "Vi phạm đã xác nhận.",
      }),
    );

    expect(response.status).toBe(200);
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: target.id } })).toMatchObject({
      accountStatus: "SUSPENDED",
    });
    expect(
      await db.prisma.authSession.findUniqueOrThrow({
        where: { tokenHash: hashToken(session.token) },
      }),
    ).toMatchObject({ revokedReason: "ACCOUNT_LOCKED" });
    expect(publishSuspended).not.toHaveBeenCalled();
  });

  it("accepts an appeal, revokes its sanction and preserves another active account lock", async () => {
    const target = await factories.user({ systemRole: "STUDENT", accountStatus: "SUSPENDED" });
    const acceptedCandidate = await priorViolation(target.id, "ACCOUNT_LOCK", "PENDING");
    await priorViolation(target.id, "ACCOUNT_LOCK", "REJECTED");
    const appeal = await db.prisma.appeal.findUniqueOrThrow({
      where: { sanctionId: acceptedCandidate.id },
    });

    const listed = await routes().listAppeals(
      new Request(`${ORIGIN}/api/v1/moderation/appeals?status=PENDING&page=1&size=10`, {
        headers: adminHeaders,
      }),
    );
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject({
      data: [{ appealId: appeal.id, status: "PENDING" }],
    });

    const response = await routes().decideAppeal(
      ...appealRequest(appeal.id, {
        decision: "ACCEPT",
        note: "Kháng nghị được chấp nhận.",
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ACCEPTED", accountStatus: "SUSPENDED" });
    expect(
      await db.prisma.sanction.findUniqueOrThrow({ where: { id: acceptedCandidate.id } }),
    ).toMatchObject({ revokedAt: NOW });
    expect(await db.prisma.appeal.findUniqueOrThrow({ where: { id: appeal.id } })).toMatchObject({
      status: "ACCEPTED",
    });
    expect(
      await db.prisma.auditLog.count({ where: { action: "MODERATION_APPEAL_ACCEPTED" } }),
    ).toBe(1);
  });

  it("báo kết quả cho người khiếu nại và chỉ hiện lại nội dung khi người xử lý chọn", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    const decide = async (restoreContent: boolean) => {
      const sanction = await priorViolation(target.id, "WARNING", "PENDING");
      const appeal = await db.prisma.appeal.findUniqueOrThrow({
        where: { sanctionId: sanction.id },
      });
      const report = await db.prisma.moderationReport.findUniqueOrThrow({
        where: { id: sanction.reportId! },
      });
      const response = await routes().decideAppeal(
        ...appealRequest(appeal.id, { decision: "ACCEPT", restoreContent, note: "Hợp lệ." }),
      );
      expect(response.status).toBe(200);
      const event = await db.prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: appeal.id },
      });
      const post = await db.prisma.feedPost.findUniqueOrThrow({ where: { id: report.targetId } });
      return {
        body: (await response.json()) as unknown,
        payload: event.payload,
        status: post.status,
      };
    };

    expect(await decide(true)).toMatchObject({
      body: { contentRestored: true },
      payload: { type: "MODERATION_APPEAL_ACCEPTED", recipientIds: [target.id] },
      status: "VISIBLE",
    });
    expect(await decide(false)).toMatchObject({
      body: { contentRestored: false },
      status: "REMOVED",
    });
  });

  it("không hiện lại bài mà chính tác giả đã xóa trước khi có kết luận", async () => {
    const target = await factories.user({ systemRole: "STUDENT" });
    const post = await createPost(target.id, "REMOVED");
    const report = await createReport(target.id, post.id, undefined, "OPEN");
    const resolved = await routes().resolveReport(
      ...resolveRequest(report.id, {
        verdict: "VIOLATION",
        sanctionLevel: "WARNING",
        note: "Tin rác",
      }),
    );
    expect(resolved.status).toBe(200);
    const sanction = await db.prisma.sanction.findFirstOrThrow({ where: { reportId: report.id } });
    const appeal = await db.prisma.appeal.create({
      data: { sanctionId: sanction.id, userId: target.id, statement: "Xem lại" },
    });
    const response = await routes().decideAppeal(
      ...appealRequest(appeal.id, { decision: "ACCEPT", restoreContent: true, note: "Hợp lệ." }),
    );
    expect(await response.json()).toMatchObject({ status: "ACCEPTED", contentRestored: false });
    expect(await db.prisma.feedPost.findUniqueOrThrow({ where: { id: post.id } })).toMatchObject({
      status: "REMOVED",
    });
  });

  it("rejects duplicate decisions and non-admin access", async () => {
    const studentUser = await factories.user({ systemRole: "STUDENT" });
    const studentHeaders = await headersFor(studentUser);
    const forbidden = await routes().listReports(
      new Request(`${ORIGIN}/api/v1/moderation/reports`, { headers: studentHeaders }),
    );
    expect(forbidden.status).toBe(403);

    const target = await factories.user({ systemRole: "STUDENT" });
    const post = await createPost(target.id);
    const report = await createReport(target.id, post.id);
    const results = await Promise.all([
      routes().resolveReport(...resolveRequest(report.id, { verdict: "DISMISS" })),
      routes().resolveReport(...resolveRequest(report.id, { verdict: "DISMISS" })),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([200, 409]);
  });
});
