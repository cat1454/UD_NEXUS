import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";

import { createCompetitionDraftRoute } from "./competition-drafts";
import { defaultResearchDeps } from "./deps";

const HOUR_MS = 3_600_000;
const TITLE = "Hệ thống quan trắc chất lượng nước";
const SUMMARY = "Đo pH và độ đục theo thời gian thực";

let db: IsolatedTestDatabase;
let factory: TestFactories;
let studentSequence = 0;
const deps = { ...defaultResearchDeps, prisma: () => db.prisma };
const CREATE_DRAFT = createCompetitionDraftRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t161");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

async function login(user: { id: string; systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t161",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}`, [CSRF_HEADER]: deriveCsrfToken(token) };
}

async function createStudent() {
  studentSequence += 1;
  const university = await factory.university();
  return factory.user({
    universityId: university.id,
    studentCode: `1021${String(studentSequence).padStart(5, "0")}`,
  });
}

interface ProjectOptions {
  readonly title?: string;
  readonly status?: string;
  readonly outcome?: "PASS" | "FAIL" | null;
}

/** Đề tài đầy đủ thuyết minh, mặc định đã nghiệm thu đạt. */
async function projectFixture({
  title = TITLE,
  status = "CLOSED",
  outcome = "PASS",
}: ProjectOptions = {}) {
  const lead = await createStudent();
  const advisor = await factory.user({ systemRole: "STAFF" });
  const unit = await factory.organizerUnit({ status: "APPROVED" });
  const project = await db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title,
      summary: SUMMARY,
      question: "Câu hỏi",
      objective: "Mục tiêu",
      method: "Phương pháp",
      status,
    },
  });
  if (outcome !== null) {
    await db.prisma.researchReport.create({
      data: {
        projectId: project.id,
        objectKey: `research/${project.id}/report.pdf`,
        submittedBy: lead.id,
        acceptance: { create: { actorId: advisor.id, outcome, comment: "Nhận xét nghiệm thu" } },
      },
    });
  }
  return { lead, advisor, project, headers: await login(lead) };
}

async function openCompetition(overrides: { status?: string; registrationDeadline?: Date } = {}) {
  const competition = await factory.competition({ status: "PUBLISHED", ...overrides });
  const now = Date.now();
  await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: "OPEN",
      opensAt: new Date(now - HOUR_MS),
      submissionDeadline: new Date(now + 48 * HOUR_MS),
    },
  });
  return competition;
}

function createDraft(headers: HeadersInit, projectId: string, body: unknown) {
  return CREATE_DRAFT(
    new Request(`http://localhost/api/v1/research-projects/${projectId}/competition-drafts`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: projectId }) },
  );
}

async function expectCreated(response: Response): Promise<string> {
  const body = (await response.json()) as { teamId: string };
  expect({ status: response.status, body }).toEqual({
    status: 201,
    body: { teamId: expect.any(String) as string, status: "RECRUITING", source: "RESEARCH" },
  });
  return body.teamId;
}

async function expectError(response: Response, status: number, errorCode: string) {
  const body = (await response.json()) as { errorCode: string; hint: string };
  expect({ status: response.status, errorCode: body.errorCode }).toEqual({ status, errorCode });
  expect(body.hint).toMatch(/\S/);
}

async function teamName(teamId: string) {
  return (await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } })).name;
}

describe("API-146 · tạo đội từ đề tài (R09, QT16)", () => {
  it("chỉ chép tên và tóm tắt, chủ nhiệm là Trưởng nhóm duy nhất", async () => {
    const { lead, project, headers } = await projectFixture();
    const member = await createStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });
    const competition = await openCompetition();

    const teamId = await expectCreated(
      await createDraft(headers, project.id, { competitionId: competition.id }),
    );

    const team = await db.prisma.team.findUniqueOrThrow({
      where: { id: teamId },
      include: { members: true },
    });
    expect(team).toMatchObject({
      competitionId: competition.id,
      name: TITLE,
      projectSummary: SUMMARY,
      status: "RECRUITING",
      source: "RESEARCH",
      inviteCode: null,
    });
    expect(team.members).toHaveLength(1);
    expect(team.members[0]).toMatchObject({
      userId: lead.id,
      role: "LEADER",
      universityId: lead.universityId,
    });
    expect(await db.prisma.researchCompetitionLink.findMany()).toMatchObject([
      { projectId: project.id, teamId, competitionId: competition.id, direction: "TO_COMPETITION" },
    ]);
    expect(
      await db.prisma.researchProject.findUniqueOrThrow({ where: { id: project.id } }),
    ).toMatchObject({ status: "CLOSED", title: TITLE });
  });

  it.each([
    { status: "CLOSED", outcome: "FAIL" },
    { status: "ACTIVE", outcome: null },
    { status: "AWAITING_ACCEPTANCE", outcome: null },
  ] as const)("NCKH-TC-13: từ chối đề tài $status, kết luận $outcome", async (options) => {
    const { project, headers } = await projectFixture(options);
    const competition = await openCompetition();

    await expectError(
      await createDraft(headers, project.id, { competitionId: competition.id }),
      409,
      "CONFLICT",
    );
    expect(await db.prisma.team.count()).toBe(0);
  });

  it("người ngoài, cộng sự và GVHD nhận 404 trước khi kiểm đầu vào", async () => {
    const { advisor, project } = await projectFixture();
    const member = await createStudent();
    await db.prisma.researchMember.create({
      data: { projectId: project.id, userId: member.id, status: "ACCEPTED" },
    });

    for (const user of [member, advisor, await createStudent()]) {
      await expectError(await createDraft(await login(user), project.id, {}), 404, "NOT_FOUND");
    }
    expect(await db.prisma.team.count()).toBe(0);
  });

  it("kiểm phiên, CSRF, đầu vào và cuộc thi", async () => {
    const { project, headers } = await projectFixture();
    const open = await openCompetition();
    const draft = await openCompetition({ status: "DRAFT" });
    const expired = await openCompetition({
      registrationDeadline: new Date(Date.now() - HOUR_MS),
    });
    const send = (body: unknown, sent: HeadersInit = headers) =>
      createDraft(sent, project.id, body);

    await expectError(await send({ competitionId: open.id }, {}), 401, "UNAUTHENTICATED");
    await expectError(
      await send({ competitionId: open.id }, { cookie: headers.cookie }),
      403,
      "CSRF_INVALID",
    );
    await expectError(await send({}), 400, "VALIDATION_ERROR");
    await expectError(await send({ competitionId: "abc" }), 400, "VALIDATION_ERROR");
    await expectError(await send({ competitionId: project.id }), 404, "NOT_FOUND");
    await expectError(await send({ competitionId: draft.id }), 404, "NOT_FOUND");
    await expectError(await send({ competitionId: expired.id }), 409, "CONFLICT");
    expect(await db.prisma.team.count()).toBe(0);
  });

  it("trả ALREADY_IN_TEAM khi chủ nhiệm đã thuộc đội khác của cuộc thi", async () => {
    const { lead, project, headers } = await projectFixture();
    const competition = await openCompetition();
    const team = await db.prisma.team.create({
      data: { competitionId: competition.id, name: "Đội cũ", source: "DIRECT" },
    });
    await db.prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        userId: lead.id,
        universityId: lead.universityId ?? "",
        role: "LEADER",
      },
    });

    await expectError(
      await createDraft(headers, project.id, { competitionId: competition.id }),
      409,
      "ALREADY_IN_TEAM",
    );
    expect(await db.prisma.team.count()).toBe(1);
    expect(await db.prisma.researchCompetitionLink.count()).toBe(0);
  });
});

describe("API-146 · chống tạo trùng (QT17)", () => {
  it("chủ nhiệm bị từ chối xác minh không tạo được đội mới nhưng vẫn mở được đội cũ", async () => {
    const { lead, project, headers } = await projectFixture();
    const [first, second] = [await openCompetition(), await openCompetition()];
    const teamId = await expectCreated(
      await createDraft(headers, project.id, { competitionId: first.id }),
    );
    await db.prisma.user.update({
      where: { id: lead.id },
      data: { verificationStatus: "UNVERIFIED", verifiedAt: null, adminRejectedVersion: 1 },
    });

    await expectError(
      await createDraft(headers, project.id, { competitionId: second.id }),
      403,
      "STUDENT_IDENTITY_REQUIRED",
    );
    const again = await createDraft(headers, project.id, { competitionId: first.id });
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ teamId });
  });

  it("gửi lại trả đội cũ, kể cả khi cuộc thi đã hết hạn đăng ký", async () => {
    const { project, headers } = await projectFixture();
    const competition = await openCompetition();
    const body = { competitionId: competition.id };
    const teamId = await expectCreated(await createDraft(headers, project.id, body));
    await db.prisma.competition.update({
      where: { id: competition.id },
      data: { registrationDeadline: new Date(Date.now() - HOUR_MS) },
    });

    const again = await createDraft(headers, project.id, body);

    expect(again.status).toBe(200);
    expect(await again.json()).toEqual({ teamId });
    expect(await db.prisma.team.count()).toBe(1);
  });

  it("NCKH-TC-17: hai yêu cầu song song chỉ tạo một đội", async () => {
    const { project, headers } = await projectFixture();
    const competition = await openCompetition();
    const body = { competitionId: competition.id };

    const responses = await Promise.all([
      createDraft(headers, project.id, body),
      createDraft(headers, project.id, body),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    const [first, second] = (await Promise.all(responses.map((item) => item.json()))) as {
      teamId: string;
    }[];
    expect(first?.teamId).toBe(second?.teamId);
    expect(await db.prisma.team.count()).toBe(1);
    expect(await db.prisma.researchCompetitionLink.count()).toBe(1);
  });

  it("một đề tài tạo được đội ở hai cuộc thi khác nhau", async () => {
    const { project, headers } = await projectFixture();
    const [first, second] = [await openCompetition(), await openCompetition()];

    const firstTeam = await expectCreated(
      await createDraft(headers, project.id, { competitionId: first.id }),
    );
    const secondTeam = await expectCreated(
      await createDraft(headers, project.id, { competitionId: second.id }),
    );

    expect(secondTeam).not.toBe(firstTeam);
    expect(await teamName(secondTeam)).toBe(TITLE);
  });
});

describe("API-146 · tên đội dài hoặc trùng", () => {
  const LONG_TITLE = "Nghiên cứu ".repeat(23).trim();

  async function takeName(competitionId: string, name: string) {
    await db.prisma.team.create({ data: { competitionId, name, source: "DIRECT" } });
  }

  it("rút gọn tên dài hơn 120 ký tự", async () => {
    const { project, headers } = await projectFixture({ title: LONG_TITLE });
    const competition = await openCompetition();

    const name = await teamName(
      await expectCreated(
        await createDraft(headers, project.id, { competitionId: competition.id }),
      ),
    );

    expect(name.length).toBeLessThanOrEqual(120);
    expect(name.endsWith("…")).toBe(true);
    expect(LONG_TITLE.startsWith(name.slice(0, -1))).toBe(true);
  });

  it("thêm số tiếp theo khi trùng tên, không phân biệt hoa thường", async () => {
    const { project, headers } = await projectFixture();
    const competition = await openCompetition();
    await takeName(competition.id, TITLE.toUpperCase());
    await takeName(competition.id, `${TITLE} (2)`);

    const teamId = await expectCreated(
      await createDraft(headers, project.id, { competitionId: competition.id }),
    );

    expect(await teamName(teamId)).toBe(`${TITLE} (3)`);
  });

  it("tên có ký tự % và _ không bị coi là trùng tên khác", async () => {
    const { project, headers } = await projectFixture({ title: "Giảm 5% _" });
    const competition = await openCompetition();
    await takeName(competition.id, "Giảm 50 lần AB");

    const teamId = await expectCreated(
      await createDraft(headers, project.id, { competitionId: competition.id }),
    );

    expect(await teamName(teamId)).toBe("Giảm 5% _");
  });

  it("vừa dài vừa trùng, gửi song song: mỗi đề tài một tên trong 120 ký tự", async () => {
    const competition = await openCompetition();
    const projects = [
      await projectFixture({ title: LONG_TITLE }),
      await projectFixture({ title: LONG_TITLE }),
      await projectFixture({ title: LONG_TITLE }),
    ];

    const responses = await Promise.all(
      projects.map(({ project, headers }) =>
        createDraft(headers, project.id, { competitionId: competition.id }),
      ),
    );

    const names = await Promise.all(
      responses.map(async (response) => teamName(await expectCreated(response))),
    );
    expect(names.map((name) => /…( \(\d+\))?$/.exec(name)?.[0]).sort()).toEqual([
      "…",
      "… (2)",
      "… (3)",
    ]);
    for (const name of names) expect(name.length).toBeLessThanOrEqual(120);
    expect(await db.prisma.researchCompetitionLink.count()).toBe(3);
  });
});
