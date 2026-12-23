// Đơn đăng ký vào đội (T-424) trên PostgreSQL thật.
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import {
  decideTeamApplicationEndpoint,
  listMyTeamApplicationsEndpoint,
  listTeamApplicationsEndpoint,
  submitTeamApplicationEndpoint,
  withdrawTeamApplicationEndpoint,
} from "./application-endpoints";
import {
  createDecideTeamApplicationHandler,
  createListMyTeamApplicationsHandler,
  createListTeamApplicationsHandler,
  createSubmitTeamApplicationHandler,
  createWithdrawTeamApplicationHandler,
} from "./application-handlers";

const NOW = new Date("2027-01-05T10:00:00.000Z");
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000);

let db: IsolatedTestDatabase;
let factories: TestFactories;
let clock = NOW;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t424");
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
  submit: apiRoute(submitTeamApplicationEndpoint, createSubmitTeamApplicationHandler(deps)),
  listTeam: apiRoute(listTeamApplicationsEndpoint, createListTeamApplicationsHandler(deps)),
  listMine: apiRoute(listMyTeamApplicationsEndpoint, createListMyTeamApplicationsHandler(deps)),
  withdraw: apiRoute(withdrawTeamApplicationEndpoint, createWithdrawTeamApplicationHandler(deps)),
  decide: apiRoute(decideTeamApplicationEndpoint, createDecideTeamApplicationHandler(deps)),
};

interface Person {
  readonly user: Awaited<ReturnType<TestFactories["user"]>>;
  readonly headers: HeadersInit;
}
interface ResponseJson {
  readonly applicationId: string;
  readonly status: string;
  readonly errorCode: string;
  readonly hint?: string;
  readonly data: readonly {
    readonly applicationId: string;
    readonly status: string;
    readonly applicant?: object;
  }[];
}

async function call(
  name: keyof typeof api,
  person: Person,
  params: Record<string, string> = {},
  body?: object,
) {
  const method = name.startsWith("list") ? "GET" : "POST";
  const response = await api[name](
    new Request("http://localhost:3000/api/v1/applications", {
      method,
      headers: person.headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    { params: Promise.resolve(params) },
  );
  return { status: response.status, json: (await response.json()) as ResponseJson };
}

const submit = (person: Person, recruitmentId: string, message?: string) =>
  call("submit", person, { recruitmentId }, message === undefined ? {} : { message });
const decide = (person: Person, applicationId: string, decision: "ACCEPT" | "REJECT") =>
  call("decide", person, { applicationId }, { decision });

async function person(overrides: Parameters<TestFactories["user"]>[0] = {}): Promise<Person> {
  const university = await factories.university();
  const user = await factories.user({
    systemRole: "STUDENT",
    verificationStatus: "DOMAIN_VERIFIED",
    universityId: university.id,
    verifiedAt: NOW,
    ...overrides,
  });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t424",
    now: NOW,
  });
  return {
    user,
    headers: {
      cookie: `${SESSION_COOKIE}=${session.token}`,
      [CSRF_HEADER]: deriveCsrfToken(session.token),
      "content-type": "application/json",
    },
  };
}

async function createCompetition(maxTeamSize = 3) {
  const competition = await factories.competition({
    status: "PUBLISHED",
    registrationDeadline: later(60),
    minTeamSize: 2,
    maxTeamSize,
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
  return competition;
}

let teamSeq = 0;

/** Đội mới có một Trưởng nhóm và một tin đang mở. */
async function createRecruitingTeam(competitionId: string, slots = 1) {
  const leader = await person();
  teamSeq += 1;
  const team = await db.prisma.team.create({
    data: { competitionId, name: `Đội T-424 ${teamSeq}`, status: "RECRUITING", source: "DIRECT" },
  });
  await addMember(team.id, competitionId, leader, "LEADER");
  const recruitment = await db.prisma.teamRecruitment.create({
    data: {
      teamId: team.id,
      createdById: leader.user.id,
      description: "Đội cần thêm người làm khảo sát.",
      neededAxis: "PEOPLE_EXPERIENCE",
      slots,
      applyDeadline: later(30),
    },
  });
  return { team, leader, recruitment };
}

function addMember(teamId: string, competitionId: string, { user }: Person, role = "MEMBER") {
  return db.prisma.teamMember.create({
    data: { teamId, competitionId, userId: user.id, universityId: user.universityId ?? "", role },
  });
}

const notificationTypes = async () => {
  const events = await db.prisma.outboxEvent.findMany({ orderBy: { id: "asc" } });
  return events.map((event) => {
    const payload = event.payload as { type: string; recipientIds: string[] };
    return [payload.type, ...payload.recipientIds];
  });
};

describe("gửi và rút đơn", () => {
  it("gửi được vào nhiều đội, rút rồi gửi lại, mỗi đội một đơn đang chờ", async () => {
    const { id } = await createCompetition();
    const first = await createRecruitingTeam(id);
    const second = await createRecruitingTeam(id);
    const student = await person();

    const sent = await submit(student, first.recruitment.id, "Mình làm khảo sát được 2 năm.");
    expect(sent).toMatchObject({ status: 201, json: { status: "PENDING" } });
    expect((await submit(student, second.recruitment.id)).status).toBe(201);
    expect((await submit(student, first.recruitment.id)).json.errorCode).toBe("CONFLICT");

    const { applicationId } = sent.json;
    const outsider = await person();
    expect((await call("withdraw", outsider, { applicationId })).status).toBe(404);
    expect((await call("withdraw", student, { applicationId })).json.status).toBe("WITHDRAWN");
    expect((await call("withdraw", student, { applicationId })).status).toBe(409);
    expect((await submit(student, first.recruitment.id)).status).toBe(201);

    // Gửi lại cùng một tin không báo Trưởng nhóm thêm lần nữa.
    expect(await notificationTypes()).toEqual([
      ["TEAM_APPLICATION_SUBMITTED", first.leader.user.id],
      ["TEAM_APPLICATION_SUBMITTED", second.leader.user.id],
    ]);
  });

  it("hai yêu cầu gửi cùng lúc chỉ tạo một đơn", async () => {
    const { id } = await createCompetition();
    const { recruitment } = await createRecruitingTeam(id);
    const student = await person();
    const results = await Promise.all([
      submit(student, recruitment.id),
      submit(student, recruitment.id),
    ]);
    expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  });

  it("từ chối người đã có đội, chưa có định danh, không phải sinh viên hoặc tin đã đóng", async () => {
    const { id } = await createCompetition();
    const target = await createRecruitingTeam(id);
    const other = await createRecruitingTeam(id);
    const code = async (who: Person) => (await submit(who, target.recruitment.id)).json.errorCode;

    expect(await code(other.leader)).toBe("ALREADY_IN_TEAM");
    const unverified = await person({ verificationStatus: "UNVERIFIED", verifiedAt: null });
    expect(await code(unverified)).toBe("STUDENT_IDENTITY_REQUIRED");
    const rejected = await person({
      verificationStatus: "UNVERIFIED",
      verifiedAt: null,
      studentCode: "102220996",
      adminRejectedVersion: 1,
    });
    expect(await code(rejected)).toBe("STUDENT_IDENTITY_REQUIRED");
    expect(await code(await person({ systemRole: "STAFF" }))).toBe("FORBIDDEN");

    clock = later(30);
    expect(await code(await person())).toBe("CONFLICT");
    expect(await db.prisma.teamApplication.count()).toBe(0);
  });

  it("lời nhắn có số điện thoại bị chặn", async () => {
    const { id } = await createCompetition();
    const { recruitment } = await createRecruitingTeam(id);
    const result = await submit(await person(), recruitment.id, "Gọi mình 0905123456 nhé.");
    expect(result.json.errorCode).toBe("CONTENT_FILTERED");
  });
});

describe("quyền xem và trả lời đơn", () => {
  it("chỉ Trưởng nhóm và người nộp xem được; không lộ email hay MSSV", async () => {
    const { id } = await createCompetition();
    const { team, leader, recruitment } = await createRecruitingTeam(id);
    const [member, student, outsider] = [await person(), await person(), await person()];
    await addMember(team.id, id, member);
    const { applicationId } = (await submit(student, recruitment.id)).json;

    const seen = await call("listTeam", leader, { teamId: team.id });
    expect(seen.json.data).toMatchObject([
      { applicationId, applicant: { userId: student.user.id, fullName: student.user.fullName } },
    ]);
    const text = JSON.stringify(seen.json);
    expect(text).not.toContain(student.user.email);
    if (student.user.studentCode) expect(text).not.toContain(student.user.studentCode);

    expect((await call("listTeam", member, { teamId: team.id })).status).toBe(403);
    expect((await call("listTeam", outsider, { teamId: team.id })).status).toBe(404);
    expect((await call("listMine", student)).json.data).toMatchObject([{ applicationId }]);
    expect((await call("listMine", outsider)).json.data).toEqual([]);

    expect((await decide(member, applicationId, "ACCEPT")).status).toBe(403);
    expect((await decide(outsider, applicationId, "ACCEPT")).status).toBe(404);
    expect((await decide(student, applicationId, "ACCEPT")).status).toBe(404);
  });

  it("từ chối thì báo người nộp và không cho gửi lại cho chính tin đó", async () => {
    const { id } = await createCompetition();
    const { leader, recruitment } = await createRecruitingTeam(id);
    const student = await person();
    const { applicationId } = (await submit(student, recruitment.id)).json;
    expect((await decide(leader, applicationId, "REJECT")).json.status).toBe("REJECTED");
    expect((await decide(leader, applicationId, "ACCEPT")).json.errorCode).toBe("CONFLICT");
    expect((await submit(student, recruitment.id)).json.errorCode).toBe("CONFLICT");
    expect((await notificationTypes()).at(-1)).toEqual([
      "TEAM_APPLICATION_REJECTED",
      student.user.id,
    ]);
  });
});

describe("nhận đơn", () => {
  it("thêm thành viên, tính lại QT3, trừ số người cần và hủy đơn chờ khác trong cuộc thi", async () => {
    const [competition, otherCompetition] = [await createCompetition(4), await createCompetition()];
    const target = await createRecruitingTeam(competition.id, 3);
    const rival = await createRecruitingTeam(competition.id);
    const elsewhere = await createRecruitingTeam(otherCompetition.id);
    const student = await person();
    const { applicationId } = (await submit(student, target.recruitment.id)).json;
    const rivalApplication = (await submit(student, rival.recruitment.id)).json.applicationId;
    const elsewhereApplication = (await submit(student, elsewhere.recruitment.id)).json
      .applicationId;

    expect(await decide(target.leader, applicationId, "ACCEPT")).toMatchObject({
      status: 200,
      json: { status: "ACCEPTED" },
    });
    expect(
      await db.prisma.team.findUniqueOrThrow({
        where: { id: target.team.id },
        select: { status: true, recruitments: { select: { slots: true, status: true } } },
      }),
    ).toEqual({ status: "ELIGIBLE", recruitments: [{ slots: 2, status: "OPEN" }] });

    const statusOf = async (id: string) =>
      (await db.prisma.teamApplication.findUniqueOrThrow({ where: { id } })).status;
    expect(await statusOf(rivalApplication)).toBe("CANCELLED");
    expect(await statusOf(elsewhereApplication)).toBe("PENDING");
    expect((await decide(rival.leader, rivalApplication, "ACCEPT")).json.errorCode).toBe(
      "CONFLICT",
    );
    expect((await notificationTypes()).at(-1)).toEqual([
      "TEAM_APPLICATION_ACCEPTED",
      student.user.id,
    ]);
  });

  it("đủ số người cần thì tin đóng dù đội còn chỗ", async () => {
    const { id } = await createCompetition(5);
    const { leader, recruitment } = await createRecruitingTeam(id, 1);
    const { applicationId } = (await submit(await person(), recruitment.id)).json;
    await decide(leader, applicationId, "ACCEPT");
    expect(
      await db.prisma.teamRecruitment.findUniqueOrThrow({ where: { id: recruitment.id } }),
    ).toMatchObject({ status: "CLOSED", closedReason: "SLOTS_FILLED" });
  });

  it("duyệt đồng thời hai đơn khi đội còn một chỗ chỉ nhận một người", async () => {
    const { id } = await createCompetition(2);
    const { team, leader, recruitment } = await createRecruitingTeam(id);
    const applications = [];
    for (const student of [await person(), await person()]) {
      applications.push((await submit(student, recruitment.id)).json.applicationId);
    }
    const results = await Promise.all(
      applications.map((applicationId) => decide(leader, applicationId, "ACCEPT")),
    );
    expect(results.map((result) => result.json.errorCode ?? "OK").sort()).toEqual([
      "OK",
      "TEAM_FULL",
    ]);
    const full = results.find((result) => result.json.errorCode === "TEAM_FULL");
    expect(full?.json.hint).toContain("Từ chối đơn này");
    expect(await db.prisma.teamMember.count({ where: { teamId: team.id } })).toBe(2);
    expect(await db.prisma.teamApplication.count({ where: { status: "PENDING" } })).toBe(1);
  });

  it("hai đội cùng nhận một sinh viên thì chỉ một đội có người đó", async () => {
    const { id } = await createCompetition();
    const teams = [await createRecruitingTeam(id), await createRecruitingTeam(id)];
    const student = await person();
    const results = await Promise.all(
      await Promise.all(
        teams.map(async ({ recruitment }) => (await submit(student, recruitment.id)).json),
      ).then((sent) =>
        sent.map(({ applicationId }, index) => {
          const leader = teams[index]?.leader;
          if (leader === undefined) throw new Error("Thiếu Trưởng nhóm.");
          return decide(leader, applicationId, "ACCEPT");
        }),
      ),
    );
    expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(await db.prisma.teamMember.count({ where: { userId: student.user.id } })).toBe(1);
  });

  it("không nhận khi hết hạn đăng ký, đội đã rút hoặc người nộp mất điều kiện; đơn vẫn chờ", async () => {
    const { id } = await createCompetition();
    const { team, leader, recruitment } = await createRecruitingTeam(id);
    const student = await person();
    const { applicationId } = (await submit(student, recruitment.id)).json;
    const attempt = async () => (await decide(leader, applicationId, "ACCEPT")).json.errorCode;

    clock = later(61);
    expect(await attempt()).toBe("DEADLINE_PASSED");
    clock = NOW;
    await db.prisma.team.update({ where: { id: team.id }, data: { status: "WITHDRAWN" } });
    expect(await attempt()).toBe("CONFLICT");
    await db.prisma.team.update({ where: { id: team.id }, data: { status: "RECRUITING" } });
    await db.prisma.user.update({
      where: { id: student.user.id },
      data: { accountStatus: "SUSPENDED" },
    });
    expect(await attempt()).toBe("CONFLICT");
    expect(await db.prisma.teamApplication.findFirstOrThrow()).toMatchObject({ status: "PENDING" });
    expect(await db.prisma.teamRecruitment.findFirstOrThrow()).toMatchObject({ slots: 1 });
  });
});
