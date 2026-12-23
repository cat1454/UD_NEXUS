// Test tích hợp API-91 gia hạn nộp bài 24 giờ (T-051, B04, QT7) trên PostgreSQL + Redis thật.
import { randomUUID } from "node:crypto";

import { formatNotificationTime, readRedisUrl } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import {
  initRoundSubmissionEndpoint,
  saveSubmissionDraftEndpoint,
  submitSubmissionEndpoint,
} from "@/lib/submissions/endpoints";
import { createRedisSubmissionFieldLockStore } from "@/lib/submissions/field-locks";
import {
  createInitRoundSubmissionHandler,
  createSaveSubmissionDraftHandler,
} from "@/lib/submissions/handlers";

import { createSubmitSubmissionHandler } from "@/lib/submissions/submit-handlers";

import { extendRoundDeadlineRoute } from "./extension";

const HOUR_MS = 3_600_000;
const DEADLINE = new Date("2027-01-10T12:00:00.000Z");
const WEB_ORIGIN = "http://localhost:3000";
const REASON = "Sự cố hạ tầng làm gián đoạn nộp bài của nhiều đội.";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
let clock = new Date(DEADLINE.getTime() - HOUR_MS);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t051");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

beforeEach(async () => {
  await db.reset();
  clock = new Date(DEADLINE.getTime() - HOUR_MS);
});

afterAll(async () => {
  await redis?.quit();
  await db?.drop();
});

async function loginAs(user: { id: string; systemRole: string }) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t051",
    now: clock,
  });
  const csrf = deriveCsrfToken(session.token);
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: csrf,
      "content-type": "application/json",
    },
  };
}

async function setup(overrides: { roundStatus?: string; extensionCount?: number } = {}) {
  const uniA = await factories.university();
  const uniB = await factories.university();
  const verified = { verificationStatus: "DOMAIN_VERIFIED", verifiedAt: clock } as const;
  const lead = await factories.user({ systemRole: "STAFF", universityId: uniA.id, ...verified });
  const collaborator = await factories.user({
    systemRole: "STAFF",
    universityId: uniA.id,
    ...verified,
  });
  const otherUnitStaff = await factories.user({
    systemRole: "STAFF",
    universityId: uniB.id,
    ...verified,
  });
  const leader = await factories.user({
    systemRole: "STUDENT",
    universityId: uniA.id,
    ...verified,
  });
  const member = await factories.user({
    systemRole: "STUDENT",
    universityId: uniB.id,
    ...verified,
  });
  const leftMember = await factories.user({
    systemRole: "STUDENT",
    universityId: uniB.id,
    ...verified,
  });
  const unit = await factories.organizerUnit({ universityId: uniA.id, contactUserId: lead.id });
  const otherUnit = await factories.organizerUnit({
    universityId: uniB.id,
    contactUserId: otherUnitStaff.id,
  });
  await db.prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
      { organizerUnitId: unit.id, userId: collaborator.id, role: "COLLABORATOR" },
      { organizerUnitId: otherUnit.id, userId: otherUnitStaff.id, role: "LEAD" },
    ],
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: lead.id,
    status: "PUBLISHED",
  });
  await db.prisma.competitionOrganizer.create({
    data: { competitionId: competition.id, userId: collaborator.id, role: "COLLABORATOR" },
  });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: overrides.roundStatus ?? "OPEN",
      opensAt: new Date(DEADLINE.getTime() - 72 * HOUR_MS),
      submissionDeadline: DEADLINE,
      closedAt: overrides.roundStatus === "CLOSED" ? DEADLINE : null,
      extensionCount: overrides.extensionCount ?? 0,
    },
  });
  const team = await db.prisma.team.create({
    data: { competitionId: competition.id, name: "Đội A", status: "RECRUITING", source: "DIRECT" },
  });
  await db.prisma.teamMember.createMany({
    data: [
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: leader.id,
        universityId: uniA.id,
        role: "LEADER",
      },
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: member.id,
        universityId: uniB.id,
        role: "MEMBER",
      },
      {
        teamId: team.id,
        competitionId: competition.id,
        userId: leftMember.id,
        universityId: uniB.id,
        role: "MEMBER",
        leftAt: clock,
      },
    ],
  });
  return {
    lead,
    collaborator,
    otherUnitStaff,
    leader,
    member,
    leftMember,
    competition,
    round,
    team,
  };
}

function extend(
  roundId: string,
  auth: { headers: Record<string, string> } | null,
  reason = REASON,
  extraHeaders: Record<string, string> = {},
) {
  const route = extendRoundDeadlineRoute(
    () => db.prisma,
    () => clock,
  );
  return route(
    new Request(`${WEB_ORIGIN}/api/v1/organizer/rounds/${roundId}/extensions`, {
      method: "POST",
      headers: { ...(auth?.headers ?? { "content-type": "application/json" }), ...extraHeaders },
      body: JSON.stringify({ reason }),
    }),
    { params: Promise.resolve({ roundId }) },
  );
}

async function errorCodeOf(response: Response) {
  return ((await response.json()) as { errorCode: string }).errorCode;
}

describe("API-91 POST /api/v1/organizer/rounds/{roundId}/extensions", () => {
  it.each(["ADVANCED", "ELIMINATED"])(
    "loại đội đã dừng bước khi gia hạn vòng sau (%s)",
    async (outcome) => {
      const { lead, round, team, competition } = await setup();
      await db.prisma.round.update({ where: { id: round.id }, data: { status: "DONE" } });
      await db.prisma.competitionResult.create({
        data: {
          competitionId: competition.id,
          roundId: round.id,
          teamId: team.id,
          outcome,
          status: "PUBLISHED",
          publishedAt: clock,
        },
      });
      const next = await db.prisma.round.create({
        data: {
          competitionId: competition.id,
          seq: 2,
          name: "Chung kết",
          status: "OPEN",
          opensAt: clock,
          submissionDeadline: DEADLINE,
        },
      });
      expect((await extend(next.id, await loginAs(lead))).status).toBe(200);
      expect(await db.prisma.outboxEvent.count()).toBe(outcome === "ADVANCED" ? 1 : 0);
    },
  );

  it("BTC của đơn vị gia hạn đúng 24 giờ: cập nhật hạn, audit và NOTIFY cho mọi thành viên còn trong đội", async () => {
    const { lead, round, leader, member, leftMember } = await setup();

    const response = await extend(round.id, await loginAs(lead));

    expect(response.status).toBe(200);
    const expected = new Date(DEADLINE.getTime() + 24 * HOUR_MS);
    expect(await response.json()).toEqual({ newDeadlineAt: expected.toISOString() });
    const stored = await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } });
    expect(stored.submissionDeadline).toEqual(expected);
    expect(stored.extensionCount).toBe(1);

    const audits = await db.prisma.auditLog.findMany();
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      actorId: lead.id,
      actorRole: "LEAD",
      action: "ROUND_DEADLINE_EXTENDED",
      targetType: "ROUND",
      targetId: round.id,
      reason: REASON,
      afterData: { submissionDeadline: expected.toISOString(), extensionCount: 1 },
    });
    expect(audits[0]?.rowHash).toMatch(/^[0-9a-f]{64}$/);

    const events = await db.prisma.outboxEvent.findMany();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      eventType: "NOTIFY",
      aggregateType: "ROUND",
      aggregateId: round.id,
    });
    const payload = events[0]?.payload as {
      recipientIds: string[];
      eventGroup: string;
      linkPath: string;
      body: string;
    };
    expect([...payload.recipientIds].sort()).toEqual([leader.id, member.id].sort());
    expect(payload.recipientIds).not.toContain(leftMember.id);
    expect(payload.eventGroup).toBe("DEADLINE");
    expect(payload.linkPath).toBe("/competitions");
    expect(payload.body).toBe(`Hạn nộp mới: ${formatNotificationTime(expected)}.`);
  });

  it("X-Correlation-Id dạng UUID được ghi vào audit; dạng khác (req_12345678) lưu null và vẫn thành công", async () => {
    const uuid = "0190a000-0000-7000-8000-000000000def";
    const first = await setup();
    const second = await setup();

    const withUuid = await extend(first.round.id, await loginAs(first.lead), REASON, {
      "X-Correlation-Id": uuid,
    });
    const withText = await extend(second.round.id, await loginAs(second.lead), REASON, {
      "X-Correlation-Id": "req_12345678",
    });

    expect([withUuid.status, withText.status]).toEqual([200, 200]);
    const audits = await db.prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(audits.map((audit) => audit.correlationId)).toEqual([uuid, null]);
  });

  it("cho phép Cộng tác viên và gia hạn trong 2 giờ sau hạn chót", async () => {
    const { collaborator, round } = await setup({ roundStatus: "CLOSED" });
    clock = new Date(DEADLINE.getTime() + 2 * HOUR_MS);

    const response = await extend(round.id, await loginAs(collaborator));

    expect(response.status).toBe(200);
    expect(await db.prisma.round.findUnique({ where: { id: round.id } })).toMatchObject({
      status: "OPEN",
      closedAt: null,
    });
  });

  it("đóng sớm vẫn không thể gia hạn khi đã qua hạn cũ", async () => {
    const { lead, round } = await setup();
    const closed = await db.prisma.round.update({
      where: { id: round.id },
      data: { status: "CLOSED" },
    });
    expect(closed.closedAt).toBeInstanceOf(Date);
    await db.prisma.round.update({
      where: { id: round.id },
      data: { closedAt: new Date(DEADLINE.getTime() - 1) },
    });
    clock = new Date(DEADLINE.getTime() + HOUR_MS);
    expect((await extend(round.id, await loginAs(lead))).status).toBe(409);
  });

  it("không mở lại vòng CLOSED đã có bài đang chấm", async () => {
    const { lead, round, team } = await setup({ roundStatus: "CLOSED" });
    clock = new Date(DEADLINE.getTime() + HOUR_MS);
    await db.prisma.submission.create({
      data: { roundId: round.id, teamId: team.id, status: "UNDER_REVIEW" },
    });
    const response = await extend(round.id, await loginAs(lead));
    expect(response.status).toBe(409);
    expect(await errorCodeOf(response)).toBe("CONFLICT");
    expect(await db.prisma.auditLog.count()).toBe(0);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it.each([10, 500])("chấp nhận lý do ở biên %i ký tự", async (length) => {
    const { lead, round } = await setup();
    expect((await extend(round.id, await loginAs(lead), "x".repeat(length))).status).toBe(200);
  });

  it("từ chối 401 khi chưa đăng nhập và 403 CSRF_INVALID khi thiếu CSRF", async () => {
    const { lead, round } = await setup();
    const auth = await loginAs(lead);

    expect((await extend(round.id, null)).status).toBe(401);
    const noCsrf = await extend(round.id, {
      headers: { cookie: auth.cookie, "content-type": "application/json" },
    });
    expect(noCsrf.status).toBe(403);
    expect(await errorCodeOf(noCsrf)).toBe("CSRF_INVALID");
    expect(
      (await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } })).extensionCount,
    ).toBe(0);
  });

  it("BTC đơn vị khác, sinh viên và vòng không tồn tại đều nhận 404, không đổi dữ liệu", async () => {
    const { otherUnitStaff, leader, round } = await setup();

    for (const user of [otherUnitStaff, leader]) {
      const response = await extend(round.id, await loginAs(user));
      expect(response.status).toBe(404);
      expect(await errorCodeOf(response)).toBe("NOT_FOUND");
    }
    const missing = await extend(
      "0190a000-0000-7000-8000-000000000000",
      await loginAs(otherUnitStaff),
    );
    expect(missing.status).toBe(404);
    expect(await db.prisma.auditLog.count()).toBe(0);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("BTC đã bị thu hồi quyền nhận 404", async () => {
    const { lead, round } = await setup();
    await db.prisma.organizerMember.updateMany({
      where: { userId: lead.id },
      data: { revokedAt: clock },
    });

    expect((await extend(round.id, await loginAs(lead))).status).toBe(404);
  });

  it("lý do ngắn, dài hoặc thiếu trả 400 VALIDATION_ERROR", async () => {
    const { lead, round } = await setup();
    const auth = await loginAs(lead);

    for (const reason of ["ngắn", REASON + "\u0000", "x".repeat(501), "   "]) {
      const response = await extend(round.id, auth, reason);
      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe("VALIDATION_ERROR");
    }
    expect(await db.prisma.auditLog.count()).toBe(0);
  });

  it("lần gia hạn thứ hai trả 409 EXTENSION_ALREADY_USED và giữ nguyên hạn", async () => {
    const { lead, round } = await setup();
    const auth = await loginAs(lead);
    expect((await extend(round.id, auth)).status).toBe(200);

    const second = await extend(round.id, auth);

    expect(second.status).toBe(409);
    expect(await errorCodeOf(second)).toBe("EXTENSION_ALREADY_USED");
    const stored = await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } });
    expect(stored.submissionDeadline).toEqual(new Date(DEADLINE.getTime() + 24 * HOUR_MS));
    expect(await db.prisma.auditLog.count()).toBe(1);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("quá 2 giờ sau hạn chót trả 409 CONFLICT; vòng chưa mở cũng 409 CONFLICT", async () => {
    const { lead, round } = await setup();
    const upcoming = await setup({ roundStatus: "UPCOMING" });
    clock = new Date(DEADLINE.getTime() + 2 * HOUR_MS + 1_000);

    const late = await extend(round.id, await loginAs(lead));
    expect(late.status).toBe(409);
    expect(await errorCodeOf(late)).toBe("CONFLICT");

    clock = new Date(DEADLINE.getTime() - HOUR_MS);
    const notOpen = await extend(upcoming.round.id, await loginAs(upcoming.lead));
    expect(notOpen.status).toBe(409);
    expect(await errorCodeOf(notOpen)).toBe("CONFLICT");
    expect(await db.prisma.auditLog.count()).toBe(0);
  });

  it("hai yêu cầu đồng thời: đúng một thành công, một nhận EXTENSION_ALREADY_USED, chỉ một audit và một sự kiện", async () => {
    const { lead, collaborator, round } = await setup();
    const [authA, authB] = await Promise.all([loginAs(lead), loginAs(collaborator)]);

    const results = await Promise.all([extend(round.id, authA), extend(round.id, authB)]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    const failed = results.find((r) => r.status === 409);
    expect(failed && (await errorCodeOf(failed))).toBe("EXTENSION_ALREADY_USED");
    const stored = await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } });
    expect(stored.submissionDeadline).toEqual(new Date(DEADLINE.getTime() + 24 * HOUR_MS));
    expect(stored.extensionCount).toBe(1);
    expect(await db.prisma.auditLog.count()).toBe(1);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it.each([
    ["audit_logs", "ghi audit lỗi"],
    ["outbox_events", "ghi Outbox lỗi"],
  ])("rollback toàn bộ khi %s bị lỗi (%s): hạn, audit và Outbox không đổi", async (table) => {
    const { lead, round } = await setup();
    const schema = `"${db.schemaName}"`;
    await db.prisma.$executeRawUnsafe(
      `CREATE FUNCTION ${schema}.t051_fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 't051 fail'; END; $$`,
    );
    await db.prisma.$executeRawUnsafe(
      `CREATE TRIGGER t051_fail BEFORE INSERT ON ${schema}."${table}" FOR EACH ROW EXECUTE FUNCTION ${schema}.t051_fail()`,
    );
    try {
      const response = await extend(round.id, await loginAs(lead));
      expect(response.status).toBe(500);
    } finally {
      await db.prisma.$executeRawUnsafe(`DROP TRIGGER t051_fail ON ${schema}."${table}"`);
      await db.prisma.$executeRawUnsafe(`DROP FUNCTION ${schema}.t051_fail()`);
    }

    const stored = await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } });
    expect(stored.submissionDeadline).toEqual(DEADLINE);
    expect(stored.extensionCount).toBe(0);
    expect(await db.prisma.auditLog.count()).toBe(0);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("hạn mới có hiệu lực khi khởi tạo, lưu nháp và nộp chính thức", async () => {
    const { lead, leader, round: previous, team, competition } = await setup();
    await db.prisma.round.update({ where: { id: previous.id }, data: { status: "DONE" } });
    // T-060: chỉ đội ADVANCED đã công bố ở vòng liền trước được khởi tạo và nộp bài vòng sau.
    await db.prisma.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: previous.id,
        teamId: team.id,
        outcome: "ADVANCED",
        status: "PUBLISHED",
        publishedAt: clock,
      },
    });
    const round = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 2,
        name: "Vòng 2",
        status: "OPEN",
        opensAt: clock,
        submissionDeadline: DEADLINE,
      },
    });
    const store = createRedisSubmissionFieldLockStore(redis, {});
    const deps = { prisma: () => db.prisma, now: () => clock, fieldLockStore: () => store };
    const init = apiRoute(initRoundSubmissionEndpoint, createInitRoundSubmissionHandler(deps));
    const save = apiRoute(saveSubmissionDraftEndpoint, createSaveSubmissionDraftHandler(deps));
    const leaderAuth = await loginAs(leader);
    const initRequest = () =>
      init(
        new Request(`${WEB_ORIGIN}/api/v1/teams/${team.id}/rounds/${round.id}/submission`, {
          method: "POST",
          headers: leaderAuth.headers,
        }),
        { params: Promise.resolve({ teamId: team.id, roundId: round.id }) },
      );

    // Trước hạn: khởi tạo được; sau hạn cũ mà chưa gia hạn: không lưu nháp được.
    const created = await initRequest();
    expect([200, 201]).toContain(created.status);
    const { submissionId } = (await created.json()) as { submissionId: string };
    const saveDraft = (baseVersion = 0) =>
      save(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
          method: "PATCH",
          headers: leaderAuth.headers,
          body: JSON.stringify({
            baseVersion,
            fields: { problem: `Vấn đề ${baseVersion}` },
            links: [{ fieldKey: "deck", url: "https://drive.google.com/file/d/public" }],
          }),
        }),
        { params: Promise.resolve({ submissionId }) },
      );
    clock = new Date(DEADLINE.getTime() + 30 * 60_000);
    const blocked = await saveDraft();
    expect(blocked.status).toBe(409);
    expect(await errorCodeOf(blocked)).toBe("DEADLINE_PASSED");

    // BTC gia hạn trong 2 giờ sau hạn chót; cùng thời điểm đó đội lưu được nháp.
    expect((await extend(round.id, await loginAs(lead))).status).toBe(200);
    const notice = await db.prisma.outboxEvent.findFirstOrThrow({
      where: { eventType: "NOTIFY", aggregateId: round.id },
    });
    expect(notice.payload).toHaveProperty("recipientIds", expect.arrayContaining([leader.id]));
    expect((await saveDraft()).status).toBe(200);

    const submit = apiRoute(
      submitSubmissionEndpoint,
      createSubmitSubmissionHandler({
        ...deps,
        redis: () => redis,
        verifyLink: (url) =>
          Promise.resolve({
            ok: true,
            checkStatus: "PUBLIC_OK",
            failureReason: null,
            normalizedUrl: url,
            host: new URL(url).hostname,
            finalUrl: url,
            redirectCount: 0,
            checkedAt: clock,
          }),
      }),
    );
    const submitVersion = (version: number) =>
      submit(
        new Request(`${WEB_ORIGIN}/api/v1/submissions/${submissionId}/submit`, {
          method: "POST",
          headers: {
            ...leaderAuth.headers,
            "Idempotency-Key": randomUUID(),
            "X-Submission-Version": String(version),
          },
        }),
        { params: Promise.resolve({ submissionId }) },
      );
    expect((await submitVersion(1)).status).toBe(200);
    // API-35 tạo OFFICIAL #2 nhưng con trỏ nháp vẫn ở #1.
    expect((await saveDraft(1)).status).toBe(200);
    expect((await submitVersion(3)).status).toBe(200);
    const official = await db.prisma.submissionVersion.findMany({
      where: { submissionId, source: "OFFICIAL" },
      orderBy: { versionNo: "asc" },
      select: { versionNo: true },
    });
    expect(official.map((row) => row.versionNo)).toEqual([2, 4]);
    expect(
      await db.prisma.submission.findUniqueOrThrow({ where: { id: submissionId } }),
    ).toMatchObject({ status: "SUBMITTED", submittedVersionNo: 4 });

    // Quá hạn mới (hạn cũ + 24 giờ) thì lại bị chặn.
    clock = new Date(DEADLINE.getTime() + 24 * HOUR_MS + 1_000);
    const late = await saveDraft(3);
    expect(late.status).toBe(409);
    expect(await errorCodeOf(late)).toBe("DEADLINE_PASSED");
  });
});
