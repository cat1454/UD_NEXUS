// API-104 (T-065) trên PostgreSQL thật: quyền BTC đúng đơn vị, công bố ngay, hẹn giờ, Idempotency-Key.
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { approveCouncilDraft, finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { IdempotencyRedis } from "@/lib/api/idempotency";
import { previewRoundDraftResultsEndpoint } from "@/lib/judging/results-endpoints";
import {
  createPreviewRoundDraftResultsHandler,
  roundResultsDeps,
} from "@/lib/judging/results-handlers";
import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken } from "@/lib/auth/session";
import { participatingTeams } from "@/lib/submissions/round-eligibility";

import { publishRoundResultsEndpoint } from "./endpoints";
import { createPublishResultsHandler } from "./publish-handler";

const NOW = new Date("2027-01-10T10:00:00.000Z");
const FUTURE = "2027-01-10T12:00:00.000Z";
const PAST = "2027-01-10T08:00:00.000Z";

function memoryRedis(): IdempotencyRedis {
  const store = new Map<string, string>();
  return {
    set: (key: string, value: string, _mode: "EX", _seconds: number, flag?: "NX") => {
      if (flag === "NX" && store.has(key)) return Promise.resolve(null);
      store.set(key, value);
      return Promise.resolve("OK" as const);
    },
    get: (key) => Promise.resolve(store.get(key) ?? null),
    del: (key) => Promise.resolve(store.delete(key) ? 1 : 0),
  };
}

let db: TestDatabase;
let redis = memoryRedis();
const tokens: Record<"lead" | "collab" | "outsider" | "student" | "admin", string> = {
  lead: "",
  collab: "",
  outsider: "",
  student: "",
  admin: "",
};
let seq = 0;
let universityId = "";
let collabId: string;
let unitId = "";
let leadId = "";
let otherUnitId = "";

const handler = () =>
  apiRoute(
    publishRoundResultsEndpoint,
    createPublishResultsHandler({ prisma: () => db.prisma, redis: () => redis, now: () => NOW }),
  );

beforeAll(async () => {
  db = await createTestDatabase("it_t065a");
  const p = db.prisma;
  universityId = (await p.university.create({ data: { code: "DUT", name: "DUT" } })).id;
  async function login(key: keyof typeof tokens, systemRole: "STUDENT" | "STAFF" | "ADMIN") {
    const user = await p.user.create({
      data: {
        email: `${key}@example.org`,
        fullName: key,
        systemRole,
        authProvider: "GOOGLE",
        providerSubject: key,
        verificationStatus: "DOMAIN_VERIFIED",
        universityId,
      },
    });
    const session = await createSession(p, {
      userId: user.id,
      systemRole,
      userAgent: "test",
      now: NOW,
    });
    tokens[key] = session.token;
    return user.id;
  }
  leadId = await login("lead", "STAFF");
  collabId = await login("collab", "STAFF");
  const outsiderId = await login("outsider", "STAFF");
  await login("student", "STUDENT");
  await login("admin", "ADMIN");
  const makeUnit = async (name: string) =>
    (
      await p.organizerUnit.create({
        data: {
          universityId,
          name,
          unitType: "CLUB",
          contactUserId: leadId,
          contactName: "Đầu mối",
          contactEmail: "dau-moi@example.org",
        },
      })
    ).id;
  unitId = await makeUnit("BTC A");
  otherUnitId = await makeUnit("BTC B");
  await p.organizerMember.createMany({
    data: [
      { organizerUnitId: unitId, userId: leadId, role: "LEAD" },
      { organizerUnitId: unitId, userId: collabId, role: "COLLABORATOR" },
      { organizerUnitId: otherUnitId, userId: outsiderId, role: "LEAD" },
    ],
  });
}, 120_000);
afterAll(async () => {
  await db?.drop();
});

async function round(options: { staged?: boolean } = {}) {
  const p = db.prisma;
  const n = ++seq;
  const competition = await p.competition.create({
    data: {
      organizerUnitId: unitId,
      slug: "api-104-" + n,
      title: "Cuộc thi " + n,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: leadId,
    },
  });
  const created = await p.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      opensAt: new Date("2027-01-02"),
      submissionDeadline: new Date("2027-01-09"),
    },
  });
  if (options.staged !== false) {
    const team = await p.team.create({
      data: { competitionId: competition.id, name: "Đội " + n, source: "DIRECT" },
    });
    const member = await p.user.create({
      data: {
        email: `m${n}@example.org`,
        fullName: "Thành viên",
        systemRole: "STUDENT",
        authProvider: "GOOGLE",
        providerSubject: "m" + n,
        verificationStatus: "DOMAIN_VERIFIED",
        universityId,
      },
    });
    await p.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        userId: member.id,
        universityId,
        role: "LEADER",
      },
    });
    await p.submission.create({
      data: { teamId: team.id, roundId: created.id, status: "SUBMITTED" },
    });
    await p.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: created.id,
        teamId: team.id,
        outcome: "ADVANCED",
      },
    });
    await finalizeRoundScoring(p, created.id);
  }
  return created.id;
}

function call(
  roundId: string,
  as: keyof typeof tokens | null,
  options: { body?: unknown; key?: string; csrf?: boolean; correlationId?: string } = {},
) {
  const token = as === null ? null : tokens[as];
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token !== null) {
    headers.cookie = "ud_session=" + token;
    if (options.csrf !== false) headers["X-CSRF-Token"] = deriveCsrfToken(token);
  }
  if (options.key !== undefined) headers["Idempotency-Key"] = options.key;
  if (options.correlationId !== undefined) headers["X-Correlation-Id"] = options.correlationId;
  return handler()(
    new Request(`http://localhost/api/v1/organizer/rounds/${roundId}/results/publish`, {
      method: "POST",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    }),
    { params: Promise.resolve({ roundId }) },
  );
}

it("API-103 phản ánh lịch hẹn, hủy và công bố thật qua API-104", async () => {
  const roundId = await round();
  const preview = apiRoute(
    previewRoundDraftResultsEndpoint,
    createPreviewRoundDraftResultsHandler({
      ...roundResultsDeps,
      prisma: () => db.prisma,
      now: () => NOW,
    }),
  );
  async function reload(): Promise<unknown> {
    const response = await preview(
      new Request(`http://localhost/api/v1/organizer/rounds/${roundId}/results/preview`, {
        headers: { cookie: "ud_session=" + tokens.lead },
      }),
      { params: Promise.resolve({ roundId }) },
    );
    expect(response.status).toBe(200);
    return response.json();
  }
  expect((await call(roundId, "lead", { body: { publishAt: FUTURE } })).status).toBe(202);
  expect(await reload()).toMatchObject({ publishAt: FUTURE, publishedAt: null });
  expect((await call(roundId, "lead", { body: { cancelSchedule: true } })).status).toBe(200);
  expect(await reload()).toMatchObject({ publishAt: null, publishedAt: null });
  expect((await call(roundId, "lead", { body: {} })).status).toBe(200);
  expect(await reload()).toMatchObject({
    publishAt: null,
    publishedAt: NOW.toISOString(),
    stale: false,
    privateLayer: [expect.objectContaining({ teamName: expect.any(String) as string })],
  });
});

const statusesOf = async (roundId: string) =>
  (await db.prisma.competitionResult.findMany({ where: { roundId } })).map((r) => r.status);

describe("API-104 khi vòng cần Trưởng BGK xác nhận (T-337)", () => {
  it.each([
    { name: "công bố ngay", body: {}, status: 200 },
    { name: "hẹn giờ", body: { publishAt: FUTURE }, status: 202 },
  ])("$name: chặn khi chưa duyệt hoặc dự thảo đã đổi, nhận khi duyệt lại", async (item) => {
    const roundId = await round();
    const p = db.prisma;
    const { competitionId } = await p.round.findUniqueOrThrow({ where: { id: roundId } });
    await p.competition.update({ where: { id: competitionId }, data: { councilRequired: true } });
    const expectBlocked = async () => {
      const response = await call(roundId, "lead", { body: item.body });
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        errorCode: "CONFLICT",
        hint: expect.stringContaining("Trưởng Ban giám khảo") as string,
      });
      expect(await statusesOf(roundId)).toEqual(["STAGED"]);
      expect(await p.round.findUniqueOrThrow({ where: { id: roundId } })).toMatchObject({
        resultsPublishAt: null,
        resultsPublishedAt: null,
      });
    };

    await expectBlocked();
    await approveCouncilDraft(p, { roundId, draftAuthorId: leadId, now: NOW });
    await p.competitionResult.updateMany({
      where: { roundId },
      data: { publicSummary: "Sửa sau khi duyệt" },
    });
    await expectBlocked();

    await approveCouncilDraft(p, { roundId, draftAuthorId: leadId, now: NOW });
    expect((await call(roundId, "lead", { body: item.body })).status).toBe(item.status);
  });

  it("chỉ đội đi tiếp đã công bố mới đủ điều kiện vào vòng sau", async () => {
    const roundId = await round();
    const p = db.prisma;
    await approveCouncilDraft(p, { roundId, draftAuthorId: leadId, now: NOW });
    const { competitionId } = await p.round.findUniqueOrThrow({ where: { id: roundId } });
    const nextRoundTeams = () => p.team.count({ where: participatingTeams(competitionId, 2) });

    expect(await nextRoundTeams()).toBe(0);
    expect((await call(roundId, "lead", { body: { publishAt: FUTURE } })).status).toBe(202);
    expect(await nextRoundTeams()).toBe(0);
    expect((await call(roundId, "lead", { body: { cancelSchedule: true } })).status).toBe(200);
    expect((await call(roundId, "lead", { body: {} })).status).toBe(200);
    expect(await nextRoundTeams()).toBe(1);
  });
});

describe("API-104 quyền", () => {
  it("chưa đăng nhập 401, thiếu CSRF 403", async () => {
    const id = await round();
    expect((await call(id, null)).status).toBe(401);
    expect((await call(id, "lead", { csrf: false })).status).toBe(403);
    expect(await statusesOf(id)).toEqual(["STAGED"]);
  });

  it("người ngoài đơn vị, sinh viên và ADMIN không thuộc đơn vị nhận 404, vòng giữ STAGED", async () => {
    const id = await round();
    for (const who of ["outsider", "student", "admin"] as const) {
      const response = await call(id, who);
      expect(response.status, who).toBe(404);
    }
    expect(await statusesOf(id)).toEqual(["STAGED"]);
  });

  it("Chủ trì công bố được; Cộng tác viên công bố, hẹn giờ hay hủy lịch đều nhận 403", async () => {
    const id = await round();
    const bodies = [undefined, { publishAt: FUTURE }, { cancelSchedule: true }];
    // Cộng tác viên của đơn vị chưa được giao cuộc thi này: không thấy vòng thi (T-437).
    for (const body of bodies) expect((await call(id, "collab", { body })).status).toBe(404);

    const { competitionId } = await db.prisma.round.findUniqueOrThrow({ where: { id } });
    await db.prisma.competitionOrganizer.create({
      data: { competitionId, userId: collabId, role: "COLLABORATOR" },
    });
    for (const body of bodies) expect((await call(id, "collab", { body })).status).toBe(403);
    expect(await statusesOf(id)).toEqual(["STAGED"]);
    expect((await call(id, "lead")).status).toBe(200);
  });

  it("vòng không tồn tại 404", async () => {
    expect((await call("01940000-0000-7000-8000-00000000ffff", "lead")).status).toBe(404);
  });
});

describe("API-104 công bố và hẹn giờ", () => {
  it("trả lại mã tương quan không phải UUID mà vẫn công bố và ghi audit", async () => {
    const id = await round();
    const correlationId = "publish-request-104";
    const response = await call(id, "lead", { correlationId });

    expect(response.status).toBe(200);
    expect(response.headers.get("X-Correlation-Id")).toBe(correlationId);
    expect(await statusesOf(id)).toEqual(["PUBLISHED"]);
    const audit = await db.prisma.auditLog.findFirstOrThrow({ where: { targetId: id } });
    expect(audit.correlationId).toBeNull();
  });

  it("công bố ngay trả 200 PUBLISHED, audit ghi người thao tác và vai trò", async () => {
    const id = await round();

    const response = await call(id, "lead");

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "PUBLISHED",
      roundId: id,
      publishedAt: NOW.toISOString(),
      resultCount: 1,
    });
    expect(await statusesOf(id)).toEqual(["PUBLISHED"]);
    const audit = await db.prisma.auditLog.findFirstOrThrow({ where: { targetId: id } });
    expect(audit).toMatchObject({
      actorId: leadId,
      actorRole: "LEAD",
      action: "RESULTS_PUBLISHED",
    });
  });

  it("công bố lần hai 409 RESULTS_ALREADY_PUBLISHED", async () => {
    const id = await round();
    await call(id, "lead");
    const response = await call(id, "lead");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "RESULTS_ALREADY_PUBLISHED" });
  });

  it("chưa có dự thảo 409 CONFLICT", async () => {
    const id = await round({ staged: false });
    const response = await call(id, "lead");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ errorCode: "CONFLICT" });
  });

  it("hẹn giờ trả 202, ghi results_publish_at và giữ STAGED; đổi giờ được", async () => {
    const id = await round();

    const response = await call(id, "lead", { body: { publishAt: FUTURE } });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ status: "SCHEDULED", roundId: id, publishAt: FUTURE });
    expect(await statusesOf(id)).toEqual(["STAGED"]);
    const later = "2027-01-10T18:00:00.000Z";
    expect((await call(id, "lead", { body: { publishAt: later } })).status).toBe(202);
    const row = await db.prisma.round.findUniqueOrThrow({ where: { id } });
    expect(row.resultsPublishAt?.toISOString()).toBe(later);
  });

  it.each(["cancel", "reschedule"])("mất Redis không khôi phục lịch cũ sau %s", async (change) => {
    redis = memoryRedis();
    const id = await round();
    const key = "10000000-0000-4000-8000-000000000007";
    const req = { key, body: { publishAt: FUTURE } };
    const original = await call(id, "lead", req);
    expect(original.status).toBe(202);
    const originalBody: unknown = await original.json();
    const later = "2027-01-10T18:00:00.000Z";
    const cancel = change === "cancel";
    const update = await call(id, "lead", {
      body: cancel ? { cancelSchedule: true } : { publishAt: later },
    });
    expect(update.status).toBe(cancel ? 200 : 202);
    redis = memoryRedis();
    expect((await call(id, "lead", { key })).status).toBe(409);
    const retry = await call(id, "lead", req);
    expect(retry.status).toBe(202);
    expect(retry.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await retry.json()).toEqual(originalBody);
    const row = await db.prisma.round.findUniqueOrThrow({ where: { id } });
    expect(row.resultsPublishAt).toEqual(cancel ? null : new Date(later));
    expect(await db.prisma.auditLog.count({ where: { targetId: id } })).toBe(2);
  });

  it("hủy lịch có audit, phát lại đúng kết quả và không nhầm với công bố ngay", async () => {
    redis = memoryRedis();
    const id = await round();
    const key = "10000000-0000-4000-8000-000000000000";
    const body = { cancelSchedule: true };
    expect((await call(id, "lead", { body: { publishAt: FUTURE } })).status).toBe(202);
    expect((await call(id, "lead", { body: { ...body, publishAt: FUTURE } })).status).toBe(400);
    const first = await call(id, "lead", { key, body });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ status: "CANCELLED", roundId: id });
    const cached = await call(id, "lead", { key, body });
    expect(cached.headers.get("Idempotent-Replayed")).toBe("true");
    redis = memoryRedis();
    const replay = await call(id, "lead", { key, body });
    expect(replay.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await replay.json()).toEqual({ status: "CANCELLED", roundId: id });
    expect((await call(id, "lead", { key })).status).toBe(409);
    expect(await statusesOf(id)).toEqual(["STAGED"]);
    expect(
      await db.prisma.auditLog.count({
        where: { targetId: id, action: "RESULTS_PUBLISH_CANCELLED" },
      }),
    ).toBe(1);
  });

  it("giờ hẹn không ở tương lai hoặc sai định dạng, trường lạ: 400", async () => {
    const id = await round();
    for (const body of [{ publishAt: PAST }, { publishAt: "mai" }, { extra: 1 }]) {
      expect((await call(id, "lead", { body })).status).toBe(400);
    }
    const row = await db.prisma.round.findUniqueOrThrow({ where: { id } });
    expect(row.resultsPublishAt).toBeNull();
  });
});

describe("API-104 Idempotency-Key", () => {
  it("gửi lặp cùng khóa trả lại đúng phản hồi 200, không ghi audit hay Outbox thêm", async () => {
    redis = memoryRedis();
    const id = await round();

    const first = await call(id, "lead", { key: "10000000-0000-4000-8000-000000000001" });
    const cached = await call(id, "lead", { key: "10000000-0000-4000-8000-000000000001" });
    expect(cached.headers.get("Idempotent-Replayed")).toBe("true");
    redis = memoryRedis();
    const second = await call(id, "lead", { key: "10000000-0000-4000-8000-000000000001" });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await second.json()).toEqual(await first.json());
    expect(await db.prisma.auditLog.count({ where: { targetId: id } })).toBe(1);
    expect(
      await db.prisma.outboxEvent.count({
        where: { idempotencyKey: { startsWith: `notify:results-published:${id}:` } },
      }),
    ).toBe(1);
  });

  it("cùng khóa khác nội dung 409; khóa sai định dạng 400", async () => {
    redis = memoryRedis();
    const id = await round();
    await call(id, "lead", {
      key: "10000000-0000-4000-8000-000000000002",
      body: { publishAt: FUTURE },
    });

    expect((await call(id, "lead", { key: "10000000-0000-4000-8000-000000000002" })).status).toBe(
      409,
    );
    expect((await call(id, "lead", { key: "non-uuid-key" })).status).toBe(400);
  });

  it("lỗi nghiệp vụ không bị lưu: sửa xong gửi lại cùng khóa chạy được", async () => {
    redis = memoryRedis();
    const id = await round({ staged: false });
    expect((await call(id, "lead", { key: "10000000-0000-4000-8000-000000000003" })).status).toBe(
      409,
    );

    const team = await db.prisma.team.create({
      data: {
        competitionId: (await db.prisma.round.findUniqueOrThrow({ where: { id } })).competitionId,
        name: "Đội muộn",
        source: "DIRECT",
      },
    });
    await db.prisma.submission.create({
      data: { teamId: team.id, roundId: id, status: "SUBMITTED" },
    });
    await db.prisma.competitionResult.create({
      data: {
        competitionId: team.competitionId,
        roundId: id,
        teamId: team.id,
        outcome: "ELIMINATED",
      },
    });
    await finalizeRoundScoring(db.prisma, id);

    expect((await call(id, "lead", { key: "10000000-0000-4000-8000-000000000003" })).status).toBe(
      200,
    );
  });

  it("hai yêu cầu đồng thời không khóa: đúng một 200, một 409", async () => {
    redis = memoryRedis();
    const id = await round();

    const responses = await Promise.all([call(id, "lead"), call(id, "lead")]);

    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await db.prisma.auditLog.count({ where: { targetId: id } })).toBe(1);
  });
});
