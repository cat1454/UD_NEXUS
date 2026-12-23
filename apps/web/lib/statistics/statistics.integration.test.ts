// T-427 trên PostgreSQL thật: API-201, API-202 (N11).
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories, type TestFactories } from "@ud-nexus/db/testing/factories";
import ExcelJS from "exceljs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth/session";

import {
  NO_YEAR_KEY,
  competitionStatisticsEndpoint,
  exportCompetitionStatisticsEndpoint,
  type CompetitionStatisticsReport,
} from "./endpoints";
import {
  createCompetitionStatisticsHandler,
  createExportCompetitionStatisticsHandler,
} from "./handlers";

const NOW = new Date("2027-02-01T00:00:00.000Z");
const YEAR_END = new Date("2026-12-31T16:59:59.000Z");
const YEAR_START = new Date("2026-12-31T17:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;

let db: TestDatabase;
let f: TestFactories;
const ids = { unitA: "", unitB: "", dut: "", vku: "" };
const cookies = { admin: "", organizer: "", student: "", competitionOnly: "" };

beforeAll(async () => {
  db = await createTestDatabase("it_t427");
  f = createTestFactories(db.prisma, { namespace: "t427" });
  const dut = await f.university({ name: "Bách khoa" });
  const vku = await f.university({ name: "=Việt Hàn" });
  const unitA = await f.organizerUnit({ name: "=HYPERLINK(1)" });
  const unitB = await f.organizerUnit({ name: "CLB B" });
  Object.assign(ids, { unitA: unitA.id, unitB: unitB.id, dut: dut.id, vku: vku.id });

  const oldYear = await addCompetition(unitA.id, "RESULTS_PUBLISHED", YEAR_END, NOW);
  const newYear = await addCompetition(unitB.id, "PUBLISHED", YEAR_START);
  const draft = await addCompetition(unitA.id, "DRAFT", YEAR_START);
  await f.competition({ status: "PUBLISHED", organizerUnitId: unitB.id });

  const [an, binh, chi, dung] = [
    await f.user({}),
    await f.user({}),
    await f.user({}),
    await f.user({ accountStatus: "SUSPENDED" }),
  ];
  const interSchool = await addTeam(oldYear.competitionId, [
    [an.id, dut.id],
    [binh.id, vku.id],
    [dung.id, vku.id],
  ]);
  await addTeam(oldYear.competitionId, [[chi.id, dut.id]]);
  // Cùng một sinh viên thi hai năm: mỗi năm tính một lần, tổng chung vẫn là một người.
  const again = await addTeam(newYear.competitionId, [[an.id, dut.id]]);
  await addTeam(newYear.competitionId, [[binh.id, vku.id]], { status: "WITHDRAWN" });
  await addTeam(draft.competitionId, [[an.id, dut.id]]);

  const session = await f.dropSession({ competitionId: newYear.competitionId, isTrial: true });
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: NOW,
      choiceEndsAt: NOW,
    },
  });
  const trial = await addTeam(newYear.competitionId, [[chi.id, dut.id]], {
    createdFromRoomId: room.id,
  });

  await addSubmission(interSchool, oldYear.roundId, NOW);
  await addSubmission(again, newYear.roundId, null);
  await addSubmission(trial, newYear.roundId, NOW);
  await db.prisma.competitionResult.create({
    data: {
      competitionId: oldYear.competitionId,
      roundId: oldYear.roundId,
      teamId: interSchool,
      status: "PUBLISHED",
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      publishedAt: NOW,
    },
  });

  const organizer = await f.user({});
  await db.prisma.organizerMember.create({
    data: { organizerUnitId: unitA.id, userId: organizer.id, role: "COLLABORATOR" },
  });
  const revoked = await f.user({});
  await db.prisma.organizerMember.create({
    data: { organizerUnitId: unitA.id, userId: revoked.id, role: "LEAD", revokedAt: NOW },
  });
  await db.prisma.competitionOrganizer.create({
    data: { competitionId: oldYear.competitionId, userId: revoked.id, role: "COLLABORATOR" },
  });
  cookies.admin = await login(await f.user({ systemRole: "ADMIN" }));
  cookies.organizer = await login(organizer);
  cookies.student = await login(an);
  cookies.competitionOnly = await login(revoked);
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

async function login(user: { id: string; systemRole: string }) {
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  return `${SESSION_COOKIE}=${token}`;
}

async function addCompetition(
  organizerUnitId: string,
  status: string,
  opensAt: Date,
  resultsPublishedAt: Date | null = null,
) {
  const competition = await f.competition({ organizerUnitId, status });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      opensAt,
      submissionDeadline: new Date(opensAt.getTime() + DAY_MS),
      resultsPublishedAt,
    },
  });
  return { competitionId: competition.id, roundId: round.id };
}

let teamCount = 0;
async function addTeam(
  competitionId: string,
  members: readonly (readonly [userId: string, universityId: string])[],
  data: { status?: string; createdFromRoomId?: string } = {},
) {
  teamCount += 1;
  const team = await db.prisma.team.create({
    data: {
      competitionId,
      name: `Đội ${teamCount}`,
      source: data.createdFromRoomId === undefined ? "DIRECT" : "DROP_SESSION",
      ...data,
    },
  });
  for (const [index, [userId, universityId]] of members.entries()) {
    await db.prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId,
        userId,
        universityId,
        role: index === 0 ? "LEADER" : "MEMBER",
      },
    });
  }
  return team.id;
}

async function addSubmission(teamId: string, roundId: string, submittedAt: Date | null) {
  await db.prisma.submission.create({
    data: {
      teamId,
      roundId,
      ...(submittedAt === null
        ? {}
        : { status: "SUBMITTED", currentVersionNo: 1, submittedVersionNo: 1, submittedAt }),
    },
  });
}

function call(query: string, cookie: string | undefined, prisma: PrismaClient = db.prisma) {
  const deps = { prisma: () => prisma, now: () => NOW };
  const route = apiRoute(competitionStatisticsEndpoint, createCompetitionStatisticsHandler(deps));
  return route(
    new Request(`http://localhost:3000/api/v1/stats/competitions?${query}`, {
      headers: cookie ? { cookie } : undefined,
    }),
  );
}

async function report(query: string, cookie = cookies.admin, prisma?: PrismaClient) {
  const response = await call(query, cookie, prisma);
  expect(response.status).toBe(200);
  return (await response.json()) as CompetitionStatisticsReport;
}

const counts = (row: CompetitionStatisticsReport["total"]) => [
  row.competitions,
  row.teams,
  row.students,
  row.submissions,
  row.submittedTeams,
  row.awards,
];

describe("API-201 số liệu", () => {
  it("nhóm theo năm GMT+7, bỏ DRAFT, phiên thử, đội rút và bài chưa nộp", async () => {
    const body = await report("");
    expect(body.scope).toBe("SYSTEM");
    expect(body.rows.map((row) => [row.key, row.label, ...counts(row)])).toEqual([
      ["2027", "Năm 2027", 1, 1, 1, 0, 0, 0],
      ["2026", "Năm 2026", 1, 2, 3, 1, 1, 1],
      [NO_YEAR_KEY, "Chưa có lịch vòng 1", 1, 0, 0, 0, 0, 0],
    ]);
    expect(counts(body.total)).toEqual([3, 3, 3, 1, 1, 1]);
    expect(body.rows.map((row) => row.submissionRate)).toEqual([0, 0.5, null]);
    expect(body.options.years).toEqual([2027, 2026]);
  });

  it("đội liên trường tính cho từng trường nhưng chỉ một lần trong tổng", async () => {
    const body = await report("groupBy=UNIVERSITY&year=2026");
    const byKey = new Map(body.rows.map((row) => [row.key, counts(row)]));
    expect(byKey.get(ids.dut)).toEqual([1, 2, 2, 1, 1, 1]);
    expect(byKey.get(ids.vku)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(counts(body.total)).toEqual([1, 2, 3, 1, 1, 1]);
  });

  it("lọc theo một trường cho đúng số liệu của dòng trường đó", async () => {
    const byUniversity = await report("groupBy=UNIVERSITY");
    for (const row of byUniversity.rows) {
      const one = await report(`universityId=${row.key}`);
      expect(counts(one.total)).toEqual(counts(row));
    }
  });

  it("nhóm theo đơn vị; tổng các đơn vị khớp tổng cuộc thi", async () => {
    const body = await report("groupBy=UNIT");
    expect(body.rows.map((row) => [row.key, row.competitions])).toEqual(
      expect.arrayContaining([
        [ids.unitA, 1],
        [ids.unitB, 2],
      ]),
    );
    const filtered = await report(`organizerUnitId=${ids.unitB}&year=2027`);
    expect(counts(filtered.total)).toEqual([1, 1, 1, 0, 0, 0]);
  });
});

describe("API-201 quyền", () => {
  it("BTC chỉ thấy đơn vị mình, kể cả trong lựa chọn bộ lọc", async () => {
    const body = await report("groupBy=UNIT", cookies.organizer);
    expect(body.scope).toBe("UNITS");
    expect(body.rows.map((row) => row.key)).toEqual([ids.unitA]);
    expect(counts(body.total)).toEqual([1, 2, 3, 1, 1, 1]);
    expect(body.options.units.map(({ id }) => id)).toEqual([ids.unitA]);
    expect(body.options.years).toEqual([2026]);
    const other = await call(`organizerUnitId=${ids.unitB}`, cookies.organizer);
    expect(other.status).toBe(403);
  });

  it("đơn vị cấp trên thấy cả nhánh bên dưới, mỗi cuộc thi một lần; nhánh khác nhận 403 (T-432)", async () => {
    // Cộng tác viên có vai trò ở cả đơn vị cấp ĐHĐN lẫn CLB bên dưới: CLB vẫn chỉ được tính một lần.
    const top = await f.organizerUnit({ name: "Đoàn ĐHĐN", unitType: "YOUTH_UNION" });
    const middle = await f.organizerUnit({ name: "Đoàn trường", unitType: "YOUTH_UNION" });
    const club = await f.organizerUnit({ name: "CLB cấp dưới" });
    const sibling = await f.organizerUnit({
      name: "Hội Sinh viên",
      unitType: "STUDENT_ASSOCIATION",
    });
    const setParent = (id: string, parentId: string | null) =>
      db.prisma.organizerUnit.update({ where: { id }, data: { parentId } });
    await setParent(middle.id, top.id);
    await setParent(club.id, middle.id);
    await addCompetition(middle.id, "PUBLISHED", YEAR_START);
    await addCompetition(club.id, "PUBLISHED", YEAR_START);
    await addCompetition(club.id, "DRAFT", YEAR_START);
    await addCompetition(sibling.id, "PUBLISHED", YEAR_START);
    const cookieOf = async (...unitIds: string[]) => {
      const user = await f.user({});
      await db.prisma.organizerMember.createMany({
        data: unitIds.map((organizerUnitId) => ({
          organizerUnitId,
          userId: user.id,
          role: "COLLABORATOR",
        })),
      });
      return login(user);
    };

    const topCookie = await cookieOf(top.id, club.id);
    const body = await report("groupBy=UNIT", topCookie);
    expect(body.rows.map((row) => [row.key, row.competitions])).toEqual([
      [club.id, 1],
      [middle.id, 1],
    ]);
    expect(body.total.competitions).toBe(2);
    expect((await report(`organizerUnitId=${club.id}`, topCookie)).total.competitions).toBe(1);
    expect((await call(`organizerUnitId=${sibling.id}`, topCookie)).status).toBe(403);

    const siblingCookie = await cookieOf(sibling.id);
    expect((await report("groupBy=UNIT", siblingCookie)).rows.map((row) => row.key)).toEqual([
      sibling.id,
    ]);
    expect((await call(`organizerUnitId=${club.id}`, siblingCookie)).status).toBe(403);
    // Cấp dưới không xem ngược lên cấp trên.
    const clubCookie = await cookieOf(club.id);
    expect((await call(`organizerUnitId=${middle.id}`, clubCookie)).status).toBe(403);

    await db.prisma.organizerUnit.update({ where: { id: top.id }, data: { status: "PENDING" } });
    const pendingTop = await report("groupBy=UNIT", topCookie);
    expect(pendingTop.rows.map((row) => row.key)).toEqual([club.id]);
  });

  it("sinh viên và người chỉ có quyền trên một cuộc thi nhận 403, khách nhận 401", async () => {
    expect((await call("", cookies.student)).status).toBe(403);
    expect((await call("", cookies.competitionOnly)).status).toBe(403);
    expect((await call("", undefined)).status).toBe(401);
  });

  it.each(["groupBy=X", "year=abc", "organizerUnitId=1"])("từ chối %s", async (query) => {
    expect((await call(query, cookies.admin)).status).toBe(400);
  });
});

describe("API-202 Excel", () => {
  const exportFile = (query: string, cookie: string) =>
    apiRoute(
      exportCompetitionStatisticsEndpoint,
      createExportCompetitionStatisticsHandler({ prisma: () => db.prisma, now: () => NOW }),
    )(
      new Request(`http://localhost:3000/api/v1/stats/competitions/export.xlsx?${query}`, {
        headers: { cookie },
      }),
    );

  it.each(["groupBy=YEAR", "groupBy=UNIT&year=2026", "groupBy=UNIVERSITY"])(
    "khớp số liệu API-201 và không có ô công thức: %s",
    async (query) => {
      const [body, file] = [await report(query), await exportFile(query, cookies.admin)];
      expect(file.status).toBe(200);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(await file.arrayBuffer());
      const sheet = workbook.worksheets[0]!;
      const header = 7;
      const cells = (row: number) =>
        [2, 3, 4, 5, 6, 8].map((column) => sheet.getRow(row).getCell(column).value);
      body.rows.forEach((row, index) => {
        expect(cells(header + 1 + index)).toEqual(counts(row));
        const label = sheet.getRow(header + 1 + index).getCell(1);
        expect(label.type).toBe(ExcelJS.ValueType.String);
        expect(label.value).toBe(row.label.startsWith("=") ? `'${row.label}` : row.label);
      });
      expect(cells(header + 1 + body.rows.length)).toEqual(counts(body.total));
    },
  );

  it("áp cùng quyền", async () => {
    expect((await exportFile("", cookies.student)).status).toBe(403);
  });
});

it("số truy vấn không tăng theo số cuộc thi, đội", async () => {
  let queries = 0;
  const counted = db.prisma.$extends({
    query: {
      $allOperations({ args, query }) {
        queries += 1;
        return query(args);
      },
    },
  }) as unknown as PrismaClient;
  const measure = async () => {
    queries = 0;
    await report("groupBy=UNIT", cookies.admin, counted);
    return queries;
  };
  const before = await measure();
  for (let index = 0; index < 4; index += 1) {
    const unit = await f.organizerUnit({ name: `Đơn vị ${index}` });
    const { competitionId } = await addCompetition(unit.id, "PUBLISHED", YEAR_START);
    await addTeam(competitionId, [[(await f.user({})).id, ids.dut]]);
  }
  expect(await measure()).toBe(before);
});
