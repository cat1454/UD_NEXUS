// API-144, API-145, API-155 trên PostgreSQL thật (R08, QT13, QT15, QT16, T-159).
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { ObjectStorageError, type ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { SESSION_COOKIE, createSession } from "@/lib/auth/session";

import { defaultResearchDeps } from "./deps";
import { downloadReportRoute, getResearchProjectRoute, listResearchProjectsRoute } from "./read";
import type { ResearchProjectDetail, ResearchProjectListItem } from "./read-endpoints";

let db: IsolatedTestDatabase;
let factory: TestFactories;
let stored: string | undefined;
const deps = {
  ...defaultResearchDeps,
  prisma: () => db.prisma,
  storage: (): ObjectStorage => ({
    put: () => Promise.resolve(),
    delete: () => Promise.resolve(),
    get: () =>
      stored === undefined
        ? Promise.reject(new ObjectStorageError(404))
        : Promise.resolve(new Response(stored).body!),
  }),
};
const listRoute = listResearchProjectsRoute(deps);
const detailRoute = getResearchProjectRoute(deps);
const reportRoute = downloadReportRoute(deps);

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t159");
  factory = createTestFactories(db.prisma);
});
beforeEach(async () => {
  await db.reset();
  stored = "%PDF-1.7";
});
afterAll(() => db?.drop());

type User = { id: string; systemRole: string };
interface List {
  data: ResearchProjectListItem[];
  meta: { total: number };
}

async function cookieOf(user: User): Promise<HeadersInit> {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t159",
    now: new Date(),
  });
  return { cookie: `${SESSION_COOKIE}=${token}` };
}

const BASE = "http://localhost/api/v1/research-projects";
const context = (id: string) => ({ params: Promise.resolve({ id }) });

async function list(user: User, query = "") {
  const response = await listRoute(
    new Request(`${BASE}${query}`, { headers: await cookieOf(user) }),
    { params: Promise.resolve({}) },
  );
  expect(response.status).toBe(200);
  return (await response.json()) as List;
}

async function read(user: User, id: string) {
  return detailRoute(new Request(`${BASE}/${id}`, { headers: await cookieOf(user) }), context(id));
}

async function detail(user: User, id: string) {
  const response = await read(user, id);
  expect(response.status).toBe(200);
  return (await response.json()) as ResearchProjectDetail;
}

async function download(user: User, id: string) {
  return reportRoute(
    new Request(`${BASE}/${id}/report`, { headers: await cookieOf(user) }),
    context(id),
  );
}

async function officerOf(organizerUnitId: string, revokedAt: Date | null = null) {
  const user = await factory.user({ systemRole: "STAFF" });
  await db.prisma.organizerMember.create({
    data: { organizerUnitId, userId: user.id, role: "COLLABORATOR", revokedAt },
  });
  return user;
}

async function fixture(status = "CLOSED") {
  const university = await factory.university();
  const lead = await factory.user({ universityId: university.id, studentCode: "102220159" });
  const [member, invited, outsider] = [
    await factory.user({}),
    await factory.user({}),
    await factory.user({}),
  ];
  const advisor = await factory.user({ systemRole: "STAFF" });
  const unit = await factory.organizerUnit({ status: "APPROVED" });
  const officer = await officerOf(unit.id);
  const project = await db.prisma.researchProject.create({
    data: {
      leadId: lead.id,
      advisorId: advisor.id,
      unitId: unit.id,
      title: "Quan trắc chất lượng nước",
      summary: "Đo pH theo thời gian thực",
      question: "Sai số bao nhiêu?",
      objective: "Dưới 5%",
      method: "So sánh đối chứng",
      status,
      members: {
        create: [
          { userId: member.id, status: "ACCEPTED" },
          { userId: invited.id, status: "PENDING" },
        ],
      },
    },
  });
  return { lead, member, invited, outsider, advisor, unit, officer, project };
}

const decide = (projectId: string, actorId: string, stage: string, approved: boolean) =>
  db.prisma.researchDecision.create({
    data: { projectId, actorId, stage, approved, reason: approved ? null : "Cần bổ sung" },
  });

async function closeProject({
  project,
  lead,
  advisor,
  officer,
}: Awaited<ReturnType<typeof fixture>>) {
  await decide(project.id, advisor.id, "ADVISOR", true);
  await decide(project.id, officer.id, "UNIT", true);
  await db.prisma.researchReport.create({
    data: {
      projectId: project.id,
      objectKey: `research/${project.id}/bao-cao.pdf`,
      submittedBy: lead.id,
      note: "Bản cuối",
      acceptance: { create: { actorId: officer.id, outcome: "PASS", comment: "Đạt yêu cầu" } },
    },
  });
}

describe("API-145 · hồ sơ đề tài theo quyền", () => {
  it("nhóm, GVHD và cán bộ đơn vị xem được kết quả nghiệm thu", async () => {
    const data = await fixture();
    await closeProject(data);
    const viewers = [
      [data.lead, "LEAD"],
      [data.member, "MEMBER"],
      [data.advisor, "ADVISOR"],
      [data.officer, "UNIT_OFFICER"],
    ] as const;
    for (const [user, role] of viewers) {
      expect(await detail(user, data.project.id)).toMatchObject({
        status: "CLOSED",
        myRoles: [role],
        report: { note: "Bản cuối", submitterName: data.lead.fullName },
        acceptance: { outcome: "PASS", comment: "Đạt yêu cầu", actorName: data.officer.fullName },
        decisions: [
          { stage: "ADVISOR", approved: true },
          { stage: "UNIT", approved: true },
        ],
      });
    }
  });

  it("người ngoài, người mới được mời và cán bộ đã thu hồi nhận 404", async () => {
    const data = await fixture();
    await closeProject(data);
    const revoked = await officerOf(data.unit.id, new Date());
    const otherUnit = await factory.organizerUnit({ status: "APPROVED" });
    for (const user of [data.outsider, data.invited, revoked, await officerOf(otherUnit.id)]) {
      const response = await read(user, data.project.id);
      expect(response.status).toBe(404);
      expect((await list(user)).data).toEqual([]);
      expect((await download(user, data.project.id)).status).toBe(404);
    }
  });

  it("chưa đăng nhập nhận 401", async () => {
    const { project } = await fixture();
    const response = await detailRoute(new Request(`${BASE}/${project.id}`), context(project.id));
    expect(response.status).toBe(401);
  });

  it("NCKH-TC-06: GVHD và cán bộ chỉ thấy khi tới lượt, giữ quyền khi bị trả về", async () => {
    const { project, advisor, officer } = await fixture("DRAFT");
    const visible = async () => [
      (await read(advisor, project.id)).status,
      (await read(officer, project.id)).status,
      (await list(advisor)).data.length,
      (await list(officer)).data.length,
    ];
    const setStatus = (status: string) =>
      db.prisma.researchProject.update({ where: { id: project.id }, data: { status } });

    expect(await visible()).toEqual([404, 404, 0, 0]);
    await setStatus("AWAITING_ADVISOR");
    expect(await visible()).toEqual([200, 404, 1, 0]);
    await decide(project.id, advisor.id, "ADVISOR", true);
    await decide(project.id, officer.id, "UNIT", false);
    await setStatus("DRAFT");
    expect(await visible()).toEqual([200, 200, 1, 1]);
  });

  it("chỉ chủ nhiệm thấy lời mời chưa được nhận; không trả email hay MSSV", async () => {
    const { project, lead, member, invited } = await fixture();
    const own = await detail(lead, project.id);
    expect(own.members.map((row) => [row.userId, row.status])).toEqual([
      [member.id, "ACCEPTED"],
      [invited.id, "PENDING"],
    ]);
    const shared = await detail(member, project.id);
    expect(shared.members.map((row) => row.userId)).toEqual([member.id]);
    expect(JSON.stringify([own, shared])).not.toMatch(/@|102220159/);
  });

  it("QT16: ẩn liên kết đội thi với người không thuộc đội", async () => {
    const { project, lead, member } = await fixture();
    const competition = await factory.competition({});
    const team = await db.prisma.team.create({
      data: { competitionId: competition.id, name: "Đội Quan trắc", source: "RESEARCH" },
    });
    const join = async (user: { id: string }) => {
      const { id: universityId } = await factory.university();
      const { id: teamId, competitionId } = team;
      await db.prisma.teamMember.create({
        data: { teamId, competitionId, userId: user.id, universityId, role: "MEMBER" },
      });
    };
    await join(lead);
    await db.prisma.researchCompetitionLink.create({
      data: {
        projectId: project.id,
        teamId: team.id,
        competitionId: team.competitionId,
        direction: "TO_COMPETITION",
      },
    });
    expect((await detail(lead, project.id)).competitionLinks).toMatchObject([
      { teamId: team.id, teamName: team.name, direction: "TO_COMPETITION" },
    ]);
    expect((await detail(member, project.id)).competitionLinks).toEqual([]);

    // Thành viên đội đích không được đọc đề tài nguồn (NCKH-TC-14).
    const newcomer = await factory.user({});
    await join(newcomer);
    // T-163: lọc theo đội chỉ trả đề tài đọc được ở cả hai phía.
    const byTeam = `?teamId=${team.id}`;
    expect((await list(lead, byTeam)).data.map((row) => row.id)).toEqual([project.id]);
    expect((await list(member, byTeam)).data).toEqual([]);
    expect((await list(newcomer, byTeam)).data).toEqual([]);
    expect((await read(newcomer, project.id)).status).toBe(404);
    expect((await download(newcomer, project.id)).status).toBe(404);
  });
});

describe("API-144 · danh sách", () => {
  it("lọc theo vai trò, trạng thái và phân trang trong phạm vi quyền", async () => {
    const data = await fixture();
    await closeProject(data);
    const own = await db.prisma.researchProject.create({
      data: { leadId: data.member.id, title: "Bản nháp riêng", summary: "Tóm tắt" },
    });

    const all = await list(data.member);
    expect(all.meta.total).toBe(2);
    expect(all.data.find((row) => row.id === data.project.id)).toMatchObject({
      outcome: "PASS",
      myRoles: ["MEMBER"],
      leadName: data.lead.fullName,
      unitName: data.unit.name,
    });
    expect((await list(data.member, "?role=LEAD")).data.map((row) => row.id)).toEqual([own.id]);
    expect((await list(data.member, "?status=CLOSED")).data.map((row) => row.id)).toEqual([
      data.project.id,
    ]);
    expect((await list(data.member, "?role=LEAD&status=CLOSED")).data).toEqual([]);
    expect(await list(data.member, "?page=2&size=1")).toMatchObject({ meta: { total: 2 } });
    expect((await list(data.outsider, "?role=UNIT_OFFICER")).data).toEqual([]);
  });

  it("bộ lọc sai nhận 400", async () => {
    const response = await listRoute(
      new Request(`${BASE}?role=ADMIN&teamId=1`, {
        headers: await cookieOf(await factory.user({})),
      }),
      { params: Promise.resolve({}) },
    );
    expect(response.status).toBe(400);
  });
});

describe("API-155 · tải báo cáo tổng kết", () => {
  it("nhóm, GVHD và cán bộ tải được tệp dạng đính kèm", async () => {
    const data = await fixture();
    await closeProject(data);
    for (const user of [data.lead, data.member, data.advisor, data.officer]) {
      const response = await download(user, data.project.id);
      expect(response.status).toBe(200);
      expect(await response.text()).toBe("%PDF-1.7");
      expect(response.headers.get("content-type")).toBe("application/pdf");
      expect(response.headers.get("content-disposition")).toBe(
        'attachment; filename="bao-cao-tong-ket.pdf"',
      );
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    }
  });

  it("chưa nộp báo cáo hoặc kho mất tệp thì nhận 404", async () => {
    const data = await fixture("ACTIVE");
    expect((await download(data.lead, data.project.id)).status).toBe(404);
    await closeProject(data);
    stored = undefined;
    expect((await download(data.lead, data.project.id)).status).toBe(404);
  });
});
