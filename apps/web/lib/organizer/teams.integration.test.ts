// Test tích hợp API-89 và API-90 (T-072, B03, QT3) trên PostgreSQL + Redis thật; fixture theo schema.
import { randomUUID } from "node:crypto";

import { readRedisUrl } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { IdempotencyRedis } from "@/lib/api/idempotency";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { organizerTeamsRoutes } from "./teams";

const NOW = new Date("2027-01-05T10:00:00.000Z");
const DEADLINE = new Date("2027-01-10T12:00:00.000Z");
const ORIGIN = "http://localhost:3000";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
const usedUserIds = new Set<string>();

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t072");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

beforeEach(async () => {
  await db.reset();
});

afterEach(async () => {
  for (const userId of usedUserIds) {
    const keys = await redis.keys(`idem:${userId}:*`);
    if (keys.length > 0) await redis.del(...keys);
  }
  usedUserIds.clear();
});

afterAll(async () => {
  await redis?.quit();
  await db?.drop();
});

const routes = (store: () => IdempotencyRedis = () => redis, now: Date = NOW) =>
  organizerTeamsRoutes({
    prisma: () => db.prisma,
    redis: store,
    now: () => now,
  });

async function loginAs(user: { id: string; systemRole: string }, now: Date = NOW) {
  usedUserIds.add(user.id);
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t072",
    now,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}

async function setup() {
  const uniA = await factories.university();
  const uniB = await factories.university();
  const verified = { verificationStatus: "DOMAIN_VERIFIED", verifiedAt: NOW } as const;
  const lead = await factories.user({ systemRole: "STAFF", universityId: uniA.id, ...verified });
  const outsider = await factories.user({
    systemRole: "STAFF",
    universityId: uniB.id,
    ...verified,
  });
  const student = await factories.user({
    systemRole: "STUDENT",
    universityId: uniA.id,
    ...verified,
  });
  const unit = await factories.organizerUnit({ universityId: uniA.id, contactUserId: lead.id });
  const otherUnit = await factories.organizerUnit({
    universityId: uniB.id,
    contactUserId: outsider.id,
  });
  await db.prisma.organizerMember.createMany({
    data: [
      { organizerUnitId: unit.id, userId: lead.id, role: "LEAD" },
      { organizerUnitId: otherUnit.id, userId: outsider.id, role: "LEAD" },
    ],
  });
  const make = async (organizerUnitId: string, createdById: string) => {
    const competition = await factories.competition({
      organizerUnitId,
      createdById,
      status: "PUBLISHED",
    });
    const round = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng 1",
        status: "OPEN",
        opensAt: new Date(NOW.getTime() - 86_400_000),
        submissionDeadline: DEADLINE,
      },
    });
    return { competition, round };
  };
  const main = await make(unit.id, lead.id);
  const other = await make(otherUnit.id, outsider.id);

  let n = 0;
  async function team(
    competitionId: string,
    name: string,
    universities: string[],
    options: { status?: string; submission?: string; roundId?: string; createdAt?: Date } = {},
  ) {
    const created = await db.prisma.team.create({
      data: {
        competitionId,
        name,
        status: options.status ?? "RECRUITING",
        source: "DIRECT",
        createdAt: options.createdAt ?? new Date(NOW.getTime() + ++n * 1000),
      },
    });
    const users = [];
    for (const [index, universityId] of universities.entries()) {
      const user = await factories.user({ systemRole: "STUDENT", universityId, ...verified });
      users.push(user.id);
      await db.prisma.teamMember.create({
        data: {
          teamId: created.id,
          competitionId,
          userId: user.id,
          universityId,
          role: index === 0 ? "LEADER" : "MEMBER",
        },
      });
    }
    if (options.submission !== undefined && options.roundId !== undefined) {
      await db.prisma.submission.create({
        data: {
          teamId: created.id,
          roundId: options.roundId,
          status: options.submission,
          linkFixDeadline: options.submission === "LINK_FIX_REQUIRED" ? DEADLINE : null,
        },
      });
    }
    return { id: created.id, users };
  }
  const roundId = main.round.id;
  const draftNone = await team(main.competition.id, "Alpha nháp", [uniA.id, uniB.id]);
  const draftSaved = await team(main.competition.id, "Beta nháp", [uniA.id, uniB.id], {
    submission: "DRAFT",
    roundId,
  });
  const linkFix = await team(main.competition.id, "Gamma sửa link", [uniA.id, uniB.id], {
    submission: "LINK_FIX_REQUIRED",
    roundId,
  });
  const submitted = await team(main.competition.id, "Delta nộp", [uniA.id, uniB.id], {
    submission: "SUBMITTED",
    roundId,
  });
  const review = await team(main.competition.id, "Epsilon duyệt", [uniA.id, uniB.id], {
    submission: "UNDER_REVIEW",
    roundId,
  });
  const oneSchool = await team(main.competition.id, "Zeta một trường", [uniA.id, uniA.id], {
    submission: "SUBMITTED",
    roundId,
  });
  const tooSmall = await team(main.competition.id, "Eta thiếu người", [uniA.id]);
  const withdrawn = await team(main.competition.id, "Theta rút", [uniA.id, uniB.id], {
    status: "WITHDRAWN",
  });
  const foreign = await team(other.competition.id, "Alpha ngoài", [uniA.id, uniB.id]);
  return {
    lead,
    outsider,
    student,
    main,
    other,
    teams: {
      draftNone,
      draftSaved,
      linkFix,
      submitted,
      review,
      oneSchool,
      tooSmall,
      withdrawn,
      foreign,
    },
  };
}

type Fixture = Awaited<ReturnType<typeof setup>>;

async function list(
  fixture: Fixture,
  query = "",
  user = fixture.lead,
  competitionId = fixture.main.competition.id,
) {
  const auth = await loginAs(user);
  return routes().list(
    new Request(`${ORIGIN}/api/v1/organizer/competitions/${competitionId}/teams${query}`, {
      headers: { cookie: auth.cookie },
    }),
    { params: Promise.resolve({ competitionId }) },
  );
}

interface ListBody {
  data: {
    teamId: string;
    name: string;
    group: string;
    reasons: string[];
    submissionId: string | null;
    judging?: { memberIds: string[]; eligibility: Record<string, string> };
    submissionStatus: string | null;
  }[];
  meta: { total: number; totalPages: number; page: number; size: number };
}

async function remind(
  fixture: Fixture,
  body: Record<string, unknown>,
  options: {
    key?: string | null;
    user?: Fixture["lead"];
    competitionId?: string;
    csrf?: boolean;
    redis?: IdempotencyRedis;
    now?: Date;
  } = {},
) {
  const auth = await loginAs(options.user ?? fixture.lead, options.now);
  const competitionId = options.competitionId ?? fixture.main.competition.id;
  const headers: Record<string, string> = { ...auth.headers };
  if (options.csrf === false) delete headers[CSRF_HEADER];
  if (options.key !== null) headers["Idempotency-Key"] = options.key ?? randomUUID();
  const store = options.redis;
  return routes(store === undefined ? undefined : () => store, options.now).remind(
    new Request(`${ORIGIN}/api/v1/organizer/competitions/${competitionId}/reminders`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ competitionId }) },
  );
}

const errorCodeOf = async (response: Response) =>
  ((await response.json()) as { errorCode: string }).errorCode;

describe("API-89 GET /api/v1/organizer/competitions/{competitionId}/teams", () => {
  it("chia đội chưa rút lui thành ba nhóm không chồng nhau và không lộ đội của cuộc thi khác", async () => {
    const fixture = await setup();
    const { teams } = fixture;

    const response = await list(fixture, "?size=100");

    expect(response.status).toBe(200);
    const body = (await response.json()) as ListBody;
    const groupOf = new Map(body.data.map((item) => [item.teamId, item.group]));
    expect(body.meta.total).toBe(7);
    expect(oneOrNone(body.data, teams.draftNone.id)).toMatchObject({ submissionId: null });
    expect(oneOrNone(body.data, teams.submitted.id)).not.toHaveProperty("judging");
    const matrix = (await (await list(fixture, "?judging=1&size=100")).json()) as ListBody;
    const submitted = oneOrNone(matrix.data, teams.submitted.id);
    expect(submitted?.submissionId).toEqual(expect.any(String));
    expect(submitted?.judging?.memberIds.length).toBeGreaterThan(0);
    expect(submitted?.judging?.eligibility).toEqual({});
    function oneOrNone(rows: ListBody["data"], id: string) {
      return rows.find((row) => row.teamId === id);
    }

    expect(groupOf.get(teams.draftNone.id)).toBe("DRAFT_NOT_SUBMITTED");
    expect(groupOf.get(teams.draftSaved.id)).toBe("DRAFT_NOT_SUBMITTED");
    expect(groupOf.get(teams.linkFix.id)).toBe("DRAFT_NOT_SUBMITTED");
    expect(groupOf.get(teams.submitted.id)).toBe("SUBMITTED");
    expect(groupOf.get(teams.review.id)).toBe("SUBMITTED");
    expect(groupOf.get(teams.oneSchool.id)).toBe("NOT_INTER_SCHOOL");
    expect(groupOf.get(teams.tooSmall.id)).toBe("NOT_INTER_SCHOOL");
    expect(groupOf.has(teams.withdrawn.id)).toBe(false);
    expect(groupOf.has(teams.foreign.id)).toBe(false);
    const oneSchool = body.data.find((item) => item.teamId === teams.oneSchool.id);
    expect(oneSchool?.reasons).toEqual(["INSUFFICIENT_UNIVERSITIES"]);
    expect(oneSchool?.submissionStatus).toBe("SUBMITTED");
  });

  it.each([
    ["DRAFT_NOT_SUBMITTED", 3],
    ["NOT_INTER_SCHOOL", 2],
    ["SUBMITTED", 2],
  ])("lọc group=%s trả %i đội và ba nhóm cộng lại đủ tổng", async (group, count) => {
    const fixture = await setup();

    const body = (await (await list(fixture, `?group=${group}`)).json()) as ListBody;

    expect(body.meta.total).toBe(count);
    expect(body.data.every((item) => item.group === group)).toBe(true);
  });

  it("API-89/90 chỉ tính đội ADVANCED đã công bố ở vòng liền trước (T-060)", async () => {
    const fixture = await setup();
    const { teams, main } = fixture;
    const competitionId = main.competition.id;
    const roundId = main.round.id;
    await db.prisma.round.update({ where: { id: roundId }, data: { status: "DONE" } });
    const next = await db.prisma.round.create({
      data: {
        competitionId,
        seq: 2,
        name: "Chung kết",
        status: "OPEN",
        opensAt: NOW,
        submissionDeadline: DEADLINE,
      },
    });
    const result = (teamId: string, outcome: "ADVANCED" | "ELIMINATED", published = true) => ({
      competitionId,
      roundId,
      teamId,
      outcome,
      status: published ? ("PUBLISHED" as const) : ("STAGED" as const),
      publishedAt: published ? NOW : null,
    });
    await db.prisma.competitionResult.createMany({
      data: [
        result(teams.draftNone.id, "ADVANCED"),
        result(teams.submitted.id, "ADVANCED"),
        result(teams.draftSaved.id, "ADVANCED", false),
        result(teams.linkFix.id, "ELIMINATED"),
        result(teams.withdrawn.id, "ADVANCED"),
      ],
    });
    await db.prisma.submission.create({
      data: { teamId: teams.submitted.id, roundId: next.id, status: "SUBMITTED" },
    });
    const page = (await (await list(fixture)).json()) as ListBody;
    const groups = new Map(page.data.map((t) => [t.teamId, t.group]));
    expect(groups.get(teams.draftNone.id)).toBe("DRAFT_NOT_SUBMITTED");
    expect(groups.get(teams.submitted.id)).toBe("SUBMITTED");
    // Kết quả STAGED, ELIMINATED, đội rút và đội chưa có kết quả vòng trước đều không được dự vòng 2.
    expect(groups.has(teams.draftSaved.id)).toBe(false);
    expect(groups.has(teams.linkFix.id)).toBe(false);
    expect(groups.has(teams.withdrawn.id)).toBe(false);
    expect(groups.has(teams.review.id)).toBe(false);
    expect(page.meta.total).toBe(2);
    const sent = await remind(fixture, { roundId: next.id, group: "DRAFT_NOT_SUBMITTED" });
    const recipients = [...teams.draftNone.users].sort();
    expect(await sent.json()).toEqual({ recipientCount: recipients.length });
    const event = await db.prisma.outboxEvent.findFirstOrThrow();
    expect(event.payload).toMatchObject({ recipientIds: recipients });
    await db.prisma.submission.create({
      data: { teamId: teams.draftNone.id, roundId: next.id, status: "SUBMITTED" },
    });
    const afterCooldown = new Date(NOW.getTime() + 60 * 60_000);
    const retry = await remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, { now: afterCooldown });
    // Không ghi roundId: mặc định vòng đang mở (vòng 2), hai đội đủ điều kiện đều đã nộp.
    expect(await retry.json()).toEqual({ recipientCount: 0 });
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("phân trang, sắp xếp theo tên và tìm theo từ khóa", async () => {
    const fixture = await setup();

    const page1 = (await (await list(fixture, "?size=3&page=1&sort=name,asc")).json()) as ListBody;
    const page3 = (await (await list(fixture, "?size=3&page=3&sort=name,asc")).json()) as ListBody;
    const keyword = (await (await list(fixture, "?keyword=ALPHA")).json()) as ListBody;

    expect(page1.data.map((item) => item.name)).toEqual(["Alpha nháp", "Beta nháp", "Delta nộp"]);
    expect(page1.meta).toMatchObject({ total: 7, totalPages: 3, size: 3 });
    expect(page3.data.map((item) => item.name)).toEqual(["Zeta một trường"]);
    expect(keyword.data.map((item) => item.name)).toEqual(["Alpha nháp"]);
  });

  it("roundId của cuộc thi khác trả 404; roundId hợp lệ dùng đúng vòng", async () => {
    const fixture = await setup();

    expect((await list(fixture, `?roundId=${fixture.other.round.id}`)).status).toBe(404);
    const body = (await (
      await list(fixture, `?roundId=${fixture.main.round.id}&group=SUBMITTED`)
    ).json()) as ListBody;
    expect(body.meta.total).toBe(2);
  });

  it("chặn: chưa đăng nhập 401, BTC đơn vị khác và sinh viên 404, cuộc thi không tồn tại 404", async () => {
    const fixture = await setup();
    const anonymous = await routes().list(
      new Request(`${ORIGIN}/api/v1/organizer/competitions/${fixture.main.competition.id}/teams`),
      { params: Promise.resolve({ competitionId: fixture.main.competition.id }) },
    );

    expect(anonymous.status).toBe(401);
    expect((await list(fixture, "", fixture.outsider)).status).toBe(404);
    expect((await list(fixture, "", fixture.student)).status).toBe(404);
    expect((await list(fixture, "", fixture.lead, randomUUID())).status).toBe(404);
  });

  it("tham số sai trả 400 VALIDATION_ERROR", async () => {
    const fixture = await setup();

    for (const query of ["?group=ALL", "?sort=email,asc", "?size=101"]) {
      const response = await list(fixture, query);
      expect(response.status).toBe(400);
      expect(await errorCodeOf(response)).toBe("VALIDATION_ERROR");
    }
  });
});

describe("API-90 POST /api/v1/organizer/competitions/{competitionId}/reminders", () => {
  it("gửi nhắc tới đúng thành viên của nhóm đã chọn qua Outbox NOTIFY và trả 202 recipientCount", async () => {
    const fixture = await setup();
    const { teams } = fixture;

    const response = await remind(fixture, {
      group: "DRAFT_NOT_SUBMITTED",
      message: "Nộp sớm nhé",
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ recipientCount: 6 });
    const events = await db.prisma.outboxEvent.findMany();
    expect(events).toHaveLength(2);
    const payloads = events.map(
      (event) => event.payload as { recipientIds: string[]; eventGroup: string; body: string },
    );
    const repair = payloads.find((p) => p.body.includes("sửa đường dẫn"));
    expect(repair?.recipientIds).toEqual([...teams.linkFix.users].sort());
    expect(repair?.body).not.toContain("hết hạn nộp lúc");
    const payload = payloads.find((p) => p !== repair)!;
    expect([...payload.recipientIds].sort()).toEqual(
      [...teams.draftNone.users, ...teams.draftSaved.users].sort(),
    );
    expect(payload.eventGroup).toBe("DEADLINE");
    expect(payload.body).toContain("Nộp sớm nhé");
    expect(payload.body).toMatch(
      /hết hạn nộp lúc \d{2}:\d{2} ngày \d{2}\/\d{2}\/\d{4} \(GMT\+7\)\.$/,
    );
    expect(payload.recipientIds).not.toContain(teams.foreign.users[0]);
    expect(payload.recipientIds).not.toContain(teams.withdrawn.users[0]);
  });

  it("giữ kết quả 0 khi mất Redis dù danh sách đã đổi", async () => {
    const f = await setup();
    const key = randomUUID();
    await db.prisma.submission.deleteMany();
    const body = { group: "SUBMITTED" };
    expect(await (await remind(f, body, { key })).json()).toEqual({ recipientCount: 0 });
    await db.prisma.submission.create({
      data: { teamId: f.teams.draftNone.id, roundId: f.main.round.id, status: "SUBMITTED" },
    });
    for (const k of await redis.keys("idem:" + f.lead.id + ":*")) await redis.del(k);
    expect(await (await remind(f, body, { key })).json()).toEqual({ recipientCount: 0 });
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("chặn NUL và chỉ nhắc sửa liên kết còn hạn sau khi đóng vòng", async () => {
    const f = await setup();
    expect((await remind(f, { group: "SUBMITTED", message: "x\u0000y" })).status).toBe(400);
    await db.prisma.round.update({ where: { id: f.main.round.id }, data: { status: "CLOSED" } });
    expect((await remind(f, { group: "SUBMITTED" })).status).toBe(409);
    expect(await (await remind(f, { group: "DRAFT_NOT_SUBMITTED" })).json()).toEqual({
      recipientCount: 2,
    });
    expect((await db.prisma.outboxEvent.findFirstOrThrow()).payload).toMatchObject({
      linkPath: "/competitions",
    });
  });

  it("nhóm không có đội nào thì recipientCount là 0 và không tạo sự kiện", async () => {
    const fixture = await setup();
    await db.prisma.submission.deleteMany();

    const response = await remind(fixture, { group: "SUBMITTED" });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ recipientCount: 0 });
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("gửi lại cùng Idempotency-Key trả kết quả cũ và không tạo thêm sự kiện; khóa khác bị giữ khoảng nghỉ", async () => {
    const fixture = await setup();
    const key = randomUUID();

    const first = await remind(fixture, { group: "SUBMITTED" }, { key });
    const replay = await remind(fixture, { group: "SUBMITTED" }, { key });
    const another = await remind(fixture, { group: "SUBMITTED" });

    expect(first.status).toBe(202);
    expect(replay.status).toBe(202);
    expect(replay.headers.get("idempotent-replayed")).toBe("true");
    expect(await replay.json()).toEqual(await first.json());
    expect(another.status).toBe(429);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("khoảng nghỉ 60 phút tính theo vòng và nhóm, chung cho cả Ban tổ chức", async () => {
    const fixture = await setup();
    const colleague = await factories.user({ systemRole: "STAFF" });
    await db.prisma.organizerMember.create({
      data: {
        organizerUnitId: fixture.main.competition.organizerUnitId,
        userId: colleague.id,
        role: "LEAD",
      },
    });
    const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
    expect((await remind(fixture, { group: "SUBMITTED" })).status).toBe(202);

    const blocked = await remind(fixture, { group: "SUBMITTED" }, { user: colleague, now: at(15) });
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe(String(45 * 60));
    expect(await blocked.json()).toMatchObject({
      errorCode: "RATE_LIMITED",
      message: "Nhóm này vừa được nhắc. Mỗi nhóm chỉ nhắc lại sau 60 phút.",
      hint: "Gửi lại được từ 18:00 ngày 05/01/2027 (GMT+7).",
    });
    // Nhóm khác không bị ảnh hưởng, và hết khoảng nghỉ thì nhắc lại được.
    expect((await remind(fixture, { group: "DRAFT_NOT_SUBMITTED" })).status).toBe(202);
    expect((await remind(fixture, { group: "SUBMITTED" }, { now: at(60) })).status).toBe(202);
  });

  it("hai người trong Ban tổ chức nhắc cùng lúc chỉ một lượt được gửi", async () => {
    const fixture = await setup();
    const statuses = (
      await Promise.all([
        remind(fixture, { group: "SUBMITTED" }),
        remind(fixture, { group: "SUBMITTED" }),
      ])
    ).map((response) => response.status);
    expect(statuses.sort()).toEqual([202, 429]);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("lượt nhắc không có ai nhận thì không mở khoảng nghỉ", async () => {
    const fixture = await setup();
    await db.prisma.submission.deleteMany();
    for (let turn = 0; turn < 2; turn += 1) {
      expect((await remind(fixture, { group: "SUBMITTED" })).status).toBe(202);
    }
  });

  it("Redis hỏng: gửi lại cùng khóa vẫn chỉ có một lượt nhắc và trả đúng recipientCount", async () => {
    const fixture = await setup();
    const key = randomUUID();
    const broken: IdempotencyRedis = {
      set: () => Promise.reject(new Error("redis down")),
      get: () => Promise.reject(new Error("redis down")),
      del: () => Promise.reject(new Error("redis down")),
    };

    const first = await remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, { key, redis: broken });
    const second = await remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, { key, redis: broken });
    expect((await remind(fixture, { group: "SUBMITTED" }, { key, redis: broken })).status).toBe(
      409,
    );

    expect(first.status).toBe(202);
    expect(await first.json()).toEqual({ recipientCount: 6 });
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual({ recipientCount: 6 });
    expect(await db.prisma.outboxEvent.count()).toBe(2);
  });

  it("khóa Redis hết hạn sau khi CSDL đã commit: gửi lại cùng khóa không tạo thêm sự kiện", async () => {
    const fixture = await setup();
    const key = randomUUID();

    const first = await remind(fixture, { group: "SUBMITTED" }, { key });
    for (const redisKey of await redis.keys(`idem:${fixture.lead.id}:*`)) await redis.del(redisKey);
    const second = await remind(fixture, { group: "SUBMITTED" }, { key });

    expect(await second.json()).toEqual(await first.json());
    expect(second.headers.get("idempotent-replayed")).toBeNull();
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("hai yêu cầu đồng thời cùng khóa khi Redis hỏng vẫn chỉ có một lượt nhắc", async () => {
    const fixture = await setup();
    const key = randomUUID();
    const broken: IdempotencyRedis = {
      set: () => Promise.reject(new Error("redis down")),
      get: () => Promise.reject(new Error("redis down")),
      del: () => Promise.reject(new Error("redis down")),
    };

    const results = await Promise.all([
      remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, { key, redis: broken }),
      remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, { key, redis: broken }),
    ]);

    expect(results.map((r) => r.status)).toEqual([202, 202]);
    expect(await Promise.all(results.map((r) => r.json()))).toEqual([
      { recipientCount: 6 },
      { recipientCount: 6 },
    ]);
    expect(await db.prisma.outboxEvent.count()).toBe(2);
  });

  it("hai yêu cầu đồng thời cùng khóa chỉ tạo một lượt sự kiện", async () => {
    const fixture = await setup();
    const key = randomUUID();

    const results = await Promise.all([
      remind(fixture, { group: "SUBMITTED" }, { key }),
      remind(fixture, { group: "SUBMITTED" }, { key }),
    ]);

    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(202);
    expect([202, 409]).toContain(statuses[1]);
    expect(await db.prisma.outboxEvent.count()).toBe(1);
  });

  it("thiếu hoặc sai Idempotency-Key trả 400; thiếu CSRF trả 403; chưa đăng nhập trả 401", async () => {
    const fixture = await setup();

    expect((await remind(fixture, { group: "SUBMITTED" }, { key: null })).status).toBe(400);
    expect((await remind(fixture, { group: "SUBMITTED" }, { key: "abc" })).status).toBe(400);
    const noCsrf = await remind(fixture, { group: "SUBMITTED" }, { csrf: false });
    expect(noCsrf.status).toBe(403);
    expect(await errorCodeOf(noCsrf)).toBe("CSRF_INVALID");
    const anonymous = await routes().remind(
      new Request(
        `${ORIGIN}/api/v1/organizer/competitions/${fixture.main.competition.id}/reminders`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "Idempotency-Key": randomUUID() },
          body: JSON.stringify({ group: "SUBMITTED" }),
        },
      ),
      { params: Promise.resolve({ competitionId: fixture.main.competition.id }) },
    );
    expect(anonymous.status).toBe(401);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("BTC đơn vị khác và sinh viên nhận 404, không tạo sự kiện; thân sai trả 400", async () => {
    const fixture = await setup();

    expect((await remind(fixture, { group: "SUBMITTED" }, { user: fixture.outsider })).status).toBe(
      404,
    );
    expect((await remind(fixture, { group: "SUBMITTED" }, { user: fixture.student })).status).toBe(
      404,
    );
    expect(
      (await remind(fixture, { group: "SUBMITTED", roundId: fixture.other.round.id })).status,
    ).toBe(404);
    expect((await remind(fixture, { group: "EVERYONE" })).status).toBe(400);
    expect(await db.prisma.outboxEvent.count()).toBe(0);
  });

  it("lỗi không được lưu làm bản chụp: cuộc thi chưa có vòng trả 409, thêm vòng rồi gửi lại cùng khóa vẫn chạy", async () => {
    const fixture = await setup();
    const key = randomUUID();
    const empty = await factories.competition({
      organizerUnitId: fixture.main.competition.organizerUnitId,
      createdById: fixture.lead.id,
      status: "PUBLISHED",
    });
    const options = { key, competitionId: empty.id };

    const blocked = await remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, options);
    expect(blocked.status).toBe(409);
    expect(await errorCodeOf(blocked)).toBe("CONFLICT");

    await db.prisma.round.create({
      data: {
        competitionId: empty.id,
        seq: 1,
        name: "Vòng 1",
        status: "OPEN",
        opensAt: new Date(NOW.getTime() - 86_400_000),
        submissionDeadline: DEADLINE,
      },
    });
    const retry = await remind(fixture, { group: "DRAFT_NOT_SUBMITTED" }, options);
    expect(retry.status).toBe(202);
    expect(retry.headers.get("idempotent-replayed")).toBeNull();
  });
});
