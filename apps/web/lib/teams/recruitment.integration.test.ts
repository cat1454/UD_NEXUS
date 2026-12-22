// Tin tuyển thành viên của đội (T-423) trên PostgreSQL thật.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { joinTeamByCodeEndpoint } from "./endpoints";
import { createJoinTeamByCodeHandler } from "./handlers";
import {
  closeTeamRecruitmentEndpoint,
  createTeamRecruitmentEndpoint,
  getTeamRecruitmentEndpoint,
  listTeamRecruitmentsEndpoint,
  updateTeamRecruitmentEndpoint,
} from "./recruitment-endpoints";
import {
  createCloseTeamRecruitmentHandler,
  createCreateTeamRecruitmentHandler,
  createGetTeamRecruitmentHandler,
  createListTeamRecruitmentsHandler,
  createUpdateTeamRecruitmentHandler,
} from "./recruitment-handlers";

interface RecruitmentJson {
  readonly recruitmentId: string;
  readonly teamId: string;
  readonly status: string;
  readonly closedReason: string | null;
}
interface ResponseJson extends RecruitmentJson {
  readonly errorCode: string;
  readonly recruitment: RecruitmentJson | null;
}
interface ListJson {
  readonly data: readonly (RecruitmentJson & { readonly universities: readonly object[] })[];
}

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2027-01-05T10:00:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);
const POST_BODY = {
  description: "Đội làm ứng dụng phân loại rác, cần bạn lo phần khảo sát người dùng.",
  neededAxis: "PEOPLE_EXPERIENCE",
  slots: 1,
  applyDeadline: later(30).toISOString(),
};

let db: IsolatedTestDatabase;
let factories: TestFactories;
let clock = NOW;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t423");
  factories = createTestFactories(db.prisma);
});
beforeEach(async () => {
  clock = NOW;
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

const deps = { prisma: () => db.prisma, now: () => clock };
const api = {
  list: apiRoute(listTeamRecruitmentsEndpoint, createListTeamRecruitmentsHandler(deps)),
  get: apiRoute(getTeamRecruitmentEndpoint, createGetTeamRecruitmentHandler(deps)),
  create: apiRoute(createTeamRecruitmentEndpoint, createCreateTeamRecruitmentHandler(deps)),
  update: apiRoute(updateTeamRecruitmentEndpoint, createUpdateTeamRecruitmentHandler(deps)),
  close: apiRoute(closeTeamRecruitmentEndpoint, createCloseTeamRecruitmentHandler(deps)),
};
const join = apiRoute(
  joinTeamByCodeEndpoint,
  createJoinTeamByCodeHandler({
    ...deps,
    inviteRateLimiter: () => ({
      reserveAttempt: () => Promise.resolve({ allowed: true, reservationId: "test" }),
      releaseAttempt: () => Promise.resolve(),
    }),
    clientIpSource: () => ({ kind: "direct" }),
  } as unknown as Parameters<typeof createJoinTeamByCodeHandler>[0]),
);

async function login(user: { id: string; systemRole: string }) {
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t423",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    [CSRF_HEADER]: deriveCsrfToken(session.token),
    "content-type": "application/json",
  };
}

async function send(
  name: Exclude<keyof typeof api, "list">,
  teamId: string,
  headers: HeadersInit,
  body?: object,
) {
  const method = { get: "GET", create: "POST", update: "PATCH", close: "POST" }[name];
  const suffix = name === "close" ? "/close" : "";
  const response = await api[name](
    new Request(`${ORIGIN}/api/v1/teams/${teamId}/recruitment${suffix}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve({ teamId }) },
  );
  return { status: response.status, json: (await response.json()) as ResponseJson };
}

async function list(headers: HeadersInit, query = "") {
  const response = await api.list(
    new Request(`${ORIGIN}/api/v1/team-recruitments${query}`, { headers }),
    {
      params: Promise.resolve({}),
    },
  );
  return { status: response.status, json: (await response.json()) as ListJson };
}

const student = (universityId: string) =>
  factories.user({
    systemRole: "STUDENT",
    verificationStatus: "DOMAIN_VERIFIED",
    universityId,
    verifiedAt: NOW,
  });

let inviteSeq = 0;

/** Đội hai người (Trưởng nhóm và thành viên khác trường) trong cuộc thi tối đa ba người. */
async function fixture() {
  const competition = await factories.competition({
    status: "PUBLISHED",
    registrationDeadline: later(60),
    minTeamSize: 2,
    maxTeamSize: 3,
    minUniversities: 1,
  });
  await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: "OPEN",
      opensAt: later(-600),
      submissionDeadline: later(600),
    },
  });
  const [uniA, uniB] = await Promise.all([factories.university(), factories.university()]);
  const [leader, member, outsider] = await Promise.all([
    student(uniA.id),
    student(uniB.id),
    student(uniB.id),
  ]);
  inviteSeq += 1;
  const inviteCode = `K7XP${"ACDEFGHJKM"[inviteSeq % 10]}${"ACDEFGHJKM"[Math.floor(inviteSeq / 10) % 10]}`;
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: `Đội T-423 ${inviteSeq}`,
      status: "ELIGIBLE",
      source: "DIRECT",
      inviteCode,
      inviteExpiresAt: later(600),
    },
  });
  await db.prisma.teamMember.createMany({
    data: [
      { userId: leader.id, universityId: uniA.id, role: "LEADER" },
      { userId: member.id, universityId: uniB.id, role: "MEMBER" },
    ].map((row) => ({ ...row, teamId: team.id, competitionId: competition.id, joinedAt: NOW })),
  });
  return {
    competition,
    team,
    inviteCode,
    uniA,
    uniB,
    users: { leader, member, outsider },
    leader: await login(leader),
    member: await login(member),
    outsider: await login(outsider),
  };
}

describe("quyền đăng, sửa và đóng tin", () => {
  it("Trưởng nhóm đăng, sửa, đóng rồi đăng tin mới; thành viên đọc được tin gần nhất", async () => {
    const { team, leader, member } = await fixture();
    expect((await send("get", team.id, member)).json).toEqual({ recruitment: null });

    const created = await send("create", team.id, leader, POST_BODY);
    expect(created.status).toBe(201);
    expect(created.json).toMatchObject({ ...POST_BODY, status: "OPEN", closedReason: null });

    const updated = await send("update", team.id, leader, { neededAxis: "TECH_DATA" });
    expect(updated.json).toMatchObject({ ...POST_BODY, neededAxis: "TECH_DATA" });

    const closed = await send("close", team.id, leader);
    expect(closed.json).toMatchObject({ status: "CLOSED", closedReason: "CLOSED_BY_LEADER" });
    expect((await send("close", team.id, leader)).status).toBe(409);
    expect((await send("update", team.id, leader, { slots: 1 })).status).toBe(409);
    expect((await send("get", team.id, member)).json.recruitment?.status).toBe("CLOSED");

    clock = later(1);
    expect((await send("create", team.id, leader, POST_BODY)).status).toBe(201);
  });

  it("thành viên thường nhận 403, người ngoài đội nhận 404 ở mọi thao tác", async () => {
    const { team, leader, member, outsider } = await fixture();
    await send("create", team.id, leader, POST_BODY);
    for (const [name, body] of [
      ["create", POST_BODY],
      ["update", { slots: 1 }],
      ["close", undefined],
    ] as const) {
      const byMember = await send(name, team.id, member, body);
      expect(byMember).toMatchObject({ status: 403, json: { errorCode: "NOT_TEAM_LEADER" } });
      expect((await send(name, team.id, outsider, body)).status).toBe(404);
    }
    expect((await send("get", team.id, outsider)).status).toBe(404);
  });

  it("hai yêu cầu đăng cùng lúc chỉ tạo một tin mở", async () => {
    const { team, leader } = await fixture();
    const results = await Promise.all([
      send("create", team.id, leader, POST_BODY),
      send("create", team.id, leader, POST_BODY),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
    expect(await db.prisma.teamRecruitment.count({ where: { status: "OPEN" } })).toBe(1);
  });
});

describe("kiểm tra nội dung tin", () => {
  it.each([
    [{ slots: 2 }, 400, "VALIDATION_ERROR"],
    [{ slots: 0 }, 400, "VALIDATION_ERROR"],
    [{ applyDeadline: later(-1).toISOString() }, 400, "VALIDATION_ERROR"],
    [{ applyDeadline: later(61).toISOString() }, 400, "VALIDATION_ERROR"],
    [{ description: "Liên hệ ban.nam@example.com để vào đội nhé." }, 400, "CONTENT_FILTERED"],
    [{ description: "Gọi 0905123456 để vào đội nhé." }, 400, "CONTENT_FILTERED"],
  ])("từ chối %j", async (change, status, code) => {
    const { team, leader } = await fixture();
    const result = await send("create", team.id, leader, { ...POST_BODY, ...change });
    expect(result).toMatchObject({ status, json: { errorCode: code } });
    expect(await db.prisma.teamRecruitment.count()).toBe(0);
  });

  it("không cho đăng khi đội đã rút hoặc hết hạn đăng ký", async () => {
    const { team, leader } = await fixture();
    await db.prisma.team.update({ where: { id: team.id }, data: { status: "WITHDRAWN" } });
    expect((await send("create", team.id, leader, POST_BODY)).json.errorCode).toBe("CONFLICT");

    await db.prisma.team.update({ where: { id: team.id }, data: { status: "ELIGIBLE" } });
    clock = later(61);
    expect((await send("create", team.id, leader, POST_BODY)).json.errorCode).toBe(
      "ROUND_NOT_OPEN",
    );
  });
});

describe("tự đóng tin", () => {
  it("đội đủ người qua mã mời thì tin đóng với lý do TEAM_FULL và rời danh sách", async () => {
    const { team, leader, outsider, inviteCode, users } = await fixture();
    await send("create", team.id, leader, POST_BODY);
    const joined = await join(
      new Request(`${ORIGIN}/api/v1/teams/join`, {
        method: "POST",
        headers: outsider,
        body: JSON.stringify({ inviteCode }),
      }),
      { params: Promise.resolve({}) },
    );
    expect(joined.status, await joined.clone().text()).toBe(200);
    expect(await db.prisma.teamRecruitment.findFirstOrThrow()).toMatchObject({
      status: "CLOSED",
      closedReason: "TEAM_FULL",
      closedAt: NOW,
    });
    expect((await list(outsider)).json.data).toEqual([]);
    expect(await db.prisma.teamMember.count({ where: { userId: users.outsider.id } })).toBe(1);
  });

  it("quá hạn nhận đơn, hết hạn đăng ký hoặc đội rút thì tin không còn mở", async () => {
    const { team, leader, outsider } = await fixture();
    await send("create", team.id, leader, POST_BODY);
    const state = async () => {
      expect((await list(outsider)).json.data).toEqual([]);
      return (await send("get", team.id, leader)).json.recruitment?.closedReason;
    };

    clock = later(30);
    expect(await state()).toBe("APPLY_DEADLINE_PASSED");
    clock = later(61);
    expect(await state()).toBe("REGISTRATION_CLOSED");
    clock = NOW;
    await db.prisma.team.update({ where: { id: team.id }, data: { status: "WITHDRAWN" } });
    expect(await state()).toBe("TEAM_WITHDRAWN");
  });

  it("đăng được tin mới khi tin cũ quá hạn, tin cũ được chốt lý do", async () => {
    const { team, leader } = await fixture();
    await send("create", team.id, leader, POST_BODY);
    clock = later(31);
    const again = { ...POST_BODY, applyDeadline: later(45).toISOString() };
    expect((await send("create", team.id, leader, again)).status).toBe(201);
    const rows = await db.prisma.teamRecruitment.findMany({ orderBy: { createdAt: "asc" } });
    expect(rows.map((row) => row.closedReason)).toEqual(["APPLY_DEADLINE_PASSED", null]);
  });
});

describe("danh sách tin", () => {
  it("tin mới đứng trước, lọc và phân trang đúng, không lộ danh tính thành viên", async () => {
    const first = await fixture();
    const second = await fixture();
    await send("create", first.team.id, first.leader, POST_BODY);
    clock = later(1);
    await send("create", second.team.id, second.leader, { ...POST_BODY, neededAxis: "TECH_DATA" });

    const ids = async (query = "") =>
      (await list(first.outsider, query)).json.data.map((row) => row.teamId);
    expect(await ids()).toEqual([second.team.id, first.team.id]);
    expect(await ids(`?competitionId=${first.competition.id}`)).toEqual([first.team.id]);
    expect(await ids("?neededAxis=TECH_DATA")).toEqual([second.team.id]);
    expect(await ids(`?universityId=${first.uniB.id}`)).toEqual([first.team.id]);
    expect(await ids("?minSlots=2")).toEqual([]);
    expect(await ids("?page=2&size=1")).toEqual([first.team.id]);

    const { json } = await list(first.outsider);
    expect(json.data[1]).toMatchObject({ memberCount: 2, maxTeamSize: 3 });
    expect(json.data[1]?.universities).toHaveLength(2);
    const text = JSON.stringify(json);
    for (const user of [first.users.leader, first.users.member]) {
      for (const secret of [user.id, user.fullName, user.email, user.studentCode]) {
        if (secret) expect(text).not.toContain(secret);
      }
    }
  });

  it("khách chưa đăng nhập nhận 401", async () => {
    expect((await list({})).status).toBe(401);
  });
});

describe("ràng buộc CSDL của đơn đăng ký", () => {
  it("mỗi sinh viên chỉ có một đơn đang chờ cho mỗi đội", async () => {
    const { team, leader, users } = await fixture();
    const { json } = await send("create", team.id, leader, POST_BODY);
    const data = {
      recruitmentId: json.recruitmentId,
      teamId: team.id,
      applicantId: users.outsider.id,
    };
    const first = await db.prisma.teamApplication.create({ data });
    await expect(db.prisma.teamApplication.create({ data })).rejects.toMatchObject({
      code: "P2002",
    });
    await db.prisma.teamApplication.update({
      where: { id: first.id },
      data: { status: "WITHDRAWN", decidedAt: NOW },
    });
    await expect(db.prisma.teamApplication.create({ data })).resolves.toBeDefined();
  });
});
