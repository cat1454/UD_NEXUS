import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { lockTeamForUpdate, teamAdvisoryLockKey } from "@/lib/teams/lock";
import { countLockQueue } from "@/lib/teams/test-lock-queue";

import { defaultResearchDeps } from "./deps";
import { createTeamResearchDraftRoute } from "./team-research-draft";

const TEAM_NAME = "Sông Hàn Xanh";
const SUMMARY = "Cảm biến theo dõi chất lượng nước sông";

let db: IsolatedTestDatabase;
let factory: TestFactories;
let studentSequence = 0;
const deps = { ...defaultResearchDeps, prisma: () => db.prisma };
const CREATE_DRAFT = createTeamResearchDraftRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t162");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

type Student = Awaited<ReturnType<typeof createStudent>>;

async function createStudent() {
  studentSequence += 1;
  const university = await factory.university();
  return factory.user({
    universityId: university.id,
    studentCode: `1022${String(studentSequence).padStart(5, "0")}`,
  });
}

async function login(user: { id: string; systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t162",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

function addMember(
  team: { id: string; competitionId: string },
  user: Student,
  data: { role: "LEADER" | "MEMBER"; leftAt?: Date },
) {
  return db.prisma.teamMember.create({
    data: {
      teamId: team.id,
      competitionId: team.competitionId,
      userId: user.id,
      universityId: user.universityId ?? "",
      ...data,
    },
  });
}

async function teamFixture(
  options: { status?: string; projectSummary?: string | null; competitionStatus?: string } = {},
) {
  const { status = "RECRUITING", projectSummary = SUMMARY, competitionStatus } = options;
  const competition = await factory.competition({ status: competitionStatus ?? "PUBLISHED" });
  const team = await db.prisma.team.create({
    data: {
      competitionId: competition.id,
      name: TEAM_NAME,
      status,
      source: "DIRECT",
      projectSummary,
    },
  });
  const leader = await createStudent();
  await addMember(team, leader, { role: "LEADER" });
  return { competition, team, leader, headers: await login(leader) };
}

async function addResult(
  team: { id: string; competitionId: string },
  outcome: "AWARDED" | "ELIMINATED",
) {
  const round = await db.prisma.round.create({
    data: {
      competitionId: team.competitionId,
      seq: 1,
      name: "Chung kết",
      status: "CLOSED",
      opensAt: new Date("2026-12-01T00:00:00Z"),
      submissionDeadline: new Date("2026-12-10T00:00:00Z"),
    },
  });
  await db.prisma.competitionResult.create({
    data: {
      competitionId: team.competitionId,
      roundId: round.id,
      teamId: team.id,
      outcome,
      awardTitle: outcome === "AWARDED" ? "Giải Nhất" : null,
    },
  });
}

function post(headers: HeadersInit, teamId: string, body?: unknown) {
  return CREATE_DRAFT(
    new Request(`http://localhost/api/v1/teams/${teamId}/research-draft`, {
      method: "POST",
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ teamId }) },
  );
}

async function readProjectId(response: Response, status: 200 | 201): Promise<string> {
  const body = (await response.json()) as { projectId: string };
  expect({ status: response.status, body }).toEqual({
    status,
    body: { projectId: expect.any(String) as string },
  });
  return body.projectId;
}

async function expectError(response: Response, status: number, errorCode: string) {
  const body = (await response.json()) as { errorCode: string; hint: string; details?: unknown };
  expect({ status: response.status, errorCode: body.errorCode }).toEqual({ status, errorCode });
  expect(body.hint).toMatch(/\S/);
  return body;
}

async function expectNothingCreated() {
  expect(await db.prisma.researchProject.count()).toBe(0);
  expect(await db.prisma.researchCompetitionLink.count()).toBe(0);
}

function readSummary(teamId: string) {
  return db.prisma.team
    .findUniqueOrThrow({ where: { id: teamId }, select: { projectSummary: true } })
    .then((team) => team.projectSummary);
}

describe("API-147 · tạo đề cương từ đội (R10, QT16)", () => {
  it("chỉ chép tên và tóm tắt, Trưởng nhóm làm chủ nhiệm, không chép thành viên", async () => {
    const { team, leader, headers } = await teamFixture();
    await addMember(team, await createStudent(), { role: "MEMBER" });

    const projectId = await readProjectId(
      await post(headers, team.id, { projectSummary: "Bị bỏ qua vì đội đã có tóm tắt" }),
      201,
    );

    const project = await db.prisma.researchProject.findUniqueOrThrow({
      where: { id: projectId },
      include: { members: true, decisions: true },
    });
    expect(project).toMatchObject({
      leadId: leader.id,
      title: TEAM_NAME,
      summary: SUMMARY,
      status: "DRAFT",
      advisorId: null,
      unitId: null,
      question: null,
      objective: null,
      method: null,
      members: [],
      decisions: [],
    });
    expect(await db.prisma.researchCompetitionLink.findMany()).toMatchObject([
      {
        projectId,
        teamId: team.id,
        competitionId: team.competitionId,
        direction: "TO_RESEARCH",
      },
    ]);
    const source = await db.prisma.team.findUniqueOrThrow({
      where: { id: team.id },
      include: { members: true },
    });
    expect(source).toMatchObject({ status: "RECRUITING", projectSummary: SUMMARY });
    expect(source.members).toHaveLength(2);
  });

  it.each(["AWARDED", "ELIMINATED"] as const)(
    "NCKH-TC-16: đội ELIGIBLE có kết quả %s vẫn tạo được, kể cả khi cuộc thi đã kết thúc",
    async (outcome) => {
      const { team, headers } = await teamFixture({
        status: "ELIGIBLE",
        competitionStatus: "ARCHIVED",
      });
      await addResult(team, outcome);

      await readProjectId(await post(headers, team.id), 201);
    },
  );

  it("NCKH-TC-16: đội WITHDRAWN nhận 409 và không tạo gì", async () => {
    const { team, headers } = await teamFixture({ status: "WITHDRAWN", projectSummary: null });

    await expectError(await post(headers, team.id, { projectSummary: SUMMARY }), 409, "CONFLICT");

    await expectNothingCreated();
    expect(await readSummary(team.id)).toBeNull();
  });

  it.each([
    [null, undefined],
    [null, {}],
    [null, { projectSummary: " \n " }],
    ["  ", {}],
  ])("NCKH-TC-15: tóm tắt đội %j, thân %j nhận 400 và giữ nguyên nguồn", async (saved, body) => {
    const { team, headers } = await teamFixture({ projectSummary: saved });

    const error = await expectError(await post(headers, team.id, body), 400, "VALIDATION_ERROR");

    expect(error.details).toMatchObject({
      fields: [{ location: "body", field: "projectSummary" }],
    });
    await expectNothingCreated();
    expect(await readSummary(team.id)).toBe(saved);
  });

  it("NCKH-TC-15: đội cũ gửi tóm tắt thì ghi vào đội và đề tài", async () => {
    const { team, headers } = await teamFixture({ projectSummary: null });

    const projectId = await readProjectId(
      await post(headers, team.id, { projectSummary: `  ${SUMMARY}\n` }),
      201,
    );

    expect(await readSummary(team.id)).toBe(SUMMARY);
    expect(
      await db.prisma.researchProject.findUniqueOrThrow({ where: { id: projectId } }),
    ).toMatchObject({ summary: SUMMARY });
  });

  it("lỗi khi ghi liên kết thì hoàn tác cả tóm tắt lẫn đề tài", async () => {
    const { team, headers } = await teamFixture({ projectSummary: null });
    const failing = createTeamResearchDraftRoute({
      ...deps,
      prisma: () =>
        db.prisma.$extends({
          query: {
            researchCompetitionLink: {
              create: () => Promise.reject(new Error("Lỗi giả lập khi ghi liên kết")),
            },
          },
        }) as unknown as ReturnType<typeof deps.prisma>,
    });

    const response = await failing(
      new Request(`http://localhost/api/v1/teams/${team.id}/research-draft`, {
        method: "POST",
        headers,
        body: JSON.stringify({ projectSummary: SUMMARY }),
      }),
      { params: Promise.resolve({ teamId: team.id }) },
    );

    expect(response.status).toBe(500);
    await expectNothingCreated();
    expect(await readSummary(team.id)).toBeNull();
  });
});

describe("API-147 · phân quyền", () => {
  it("người ngoài đội, người đã rời đội và đội không tồn tại đều nhận 404", async () => {
    const { team, headers } = await teamFixture();
    const former = await createStudent();
    await addMember(team, former, { role: "MEMBER", leftAt: new Date() });
    const staff = await factory.user({ systemRole: "STAFF" });

    for (const user of [await createStudent(), former, staff]) {
      await expectError(await post(await login(user), team.id), 404, "NOT_FOUND");
    }
    await expectError(
      await post(headers, "01940000-0000-7000-8000-000000000001"),
      404,
      "NOT_FOUND",
    );
    await expectNothingCreated();
  });

  it("thành viên thường nhận 403 NOT_TEAM_LEADER, kể cả khi đội đã rút", async () => {
    for (const status of ["RECRUITING", "WITHDRAWN"]) {
      const { team } = await teamFixture({ status });
      const member = await createStudent();
      await addMember(team, member, { role: "MEMBER" });
      await expectError(await post(await login(member), team.id), 403, "NOT_TEAM_LEADER");
    }
    await expectNothingCreated();
  });

  it("chưa đăng nhập nhận 401, thiếu CSRF nhận 403, tài khoản bị khóa nhận 403", async () => {
    const { team, leader, headers } = await teamFixture();

    await expectError(await post({}, team.id), 401, "UNAUTHENTICATED");
    await expectError(await post({ cookie: headers.cookie }, team.id), 403, "CSRF_INVALID");
    await db.prisma.user.update({
      where: { id: leader.id },
      data: { accountStatus: "SUSPENDED" },
    });
    await expectError(await post(headers, team.id), 403, "ACCOUNT_SUSPENDED");
    await expectNothingCreated();
  });

  it("Trưởng nhóm mất định danh trường không thể làm chủ nhiệm (QT13)", async () => {
    const { team, leader, headers } = await teamFixture();
    await db.prisma.user.update({ where: { id: leader.id }, data: { studentCode: null } });

    await expectError(await post(headers, team.id), 403, "STUDENT_IDENTITY_REQUIRED");
    await expectNothingCreated();
  });
});

describe("API-147 · gửi lại và đồng thời (QT17)", () => {
  it("NCKH-TC-18: Trưởng nhóm nhận đề tài cũ, thành viên 403, người ngoài 404", async () => {
    const { team, headers } = await teamFixture();
    const member = await createStudent();
    await addMember(team, member, { role: "MEMBER" });
    const projectId = await readProjectId(await post(headers, team.id), 201);

    for (const body of [undefined, {}, { projectSummary: "  " }]) {
      expect(await readProjectId(await post(headers, team.id, body), 200)).toBe(projectId);
    }
    await expectError(await post(await login(member), team.id, {}), 403, "NOT_TEAM_LEADER");
    await expectError(
      await post(await login(await createStudent()), team.id, {}),
      404,
      "NOT_FOUND",
    );
    expect(await db.prisma.researchProject.count()).toBe(1);
  });

  it("đội rút sau khi đã có đề tài vẫn nhận lại đề tài cũ", async () => {
    const { team, headers } = await teamFixture();
    const projectId = await readProjectId(await post(headers, team.id), 201);
    await db.prisma.team.update({ where: { id: team.id }, data: { status: "WITHDRAWN" } });

    expect(await readProjectId(await post(headers, team.id), 200)).toBe(projectId);
  });

  it("đội sinh ra từ đề tài (TO_COMPETITION) vẫn tạo được đề tài mới", async () => {
    const { team, leader, headers } = await teamFixture();
    const origin = await db.prisma.researchProject.create({
      data: { leadId: leader.id, title: "Đề tài nguồn", summary: SUMMARY },
    });
    await db.prisma.researchCompetitionLink.create({
      data: {
        projectId: origin.id,
        teamId: team.id,
        competitionId: team.competitionId,
        direction: "TO_COMPETITION",
      },
    });

    expect(await readProjectId(await post(headers, team.id), 201)).not.toBe(origin.id);
  });

  it("nhiều yêu cầu song song chỉ tạo một đề tài và một liên kết", async () => {
    const { team, headers } = await teamFixture({ projectSummary: null });

    const responses = await Promise.all(
      Array.from({ length: 4 }, () => post(headers, team.id, { projectSummary: SUMMARY })),
    );

    expect(responses.map((response) => response.status).sort()).toEqual([200, 200, 200, 201]);
    const bodies = (await Promise.all(responses.map((response) => response.json()))) as {
      projectId: string;
    }[];
    expect(new Set(bodies.map((body) => body.projectId)).size).toBe(1);
    expect(await db.prisma.researchProject.count()).toBe(1);
    expect(await db.prisma.researchCompetitionLink.count()).toBe(1);
  });

  it("mất quyền Trưởng nhóm trong lúc chờ khóa đội thì bị từ chối", async () => {
    const { team, leader, headers } = await teamFixture();
    let pending: Promise<Response> | undefined;

    await db.prisma.$transaction(async (tx) => {
      await lockTeamForUpdate(tx, team.id);
      pending = post(headers, team.id);
      await expect
        .poll(() => countLockQueue(db, teamAdvisoryLockKey(team.id)), { timeout: 3_000 })
        .toBe(1);
      await tx.teamMember.updateMany({
        where: { teamId: team.id, userId: leader.id },
        data: { role: "MEMBER" },
      });
    });

    if (!pending) throw new Error("Yêu cầu chưa được gửi.");
    await expectError(await pending, 403, "NOT_TEAM_LEADER");
    await expectNothingCreated();
  });
});
