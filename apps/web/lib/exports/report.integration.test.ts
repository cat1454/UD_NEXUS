import ExcelJS from "exceljs";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { createSession, SESSION_COOKIE } from "@/lib/auth/session";

import { createRoundResultsFixture } from "../judging/results-fixture";
import { createExportCompetitionReportHandler } from "./report-handlers";
import { exportCompetitionReportEndpoint } from "./report-endpoints";

const now = new Date("2026-12-19T09:00:00Z");
let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t097_report");
  prisma = db.prisma;
});

afterAll(async () => db?.drop());

const route = apiRoute(
  exportCompetitionReportEndpoint,
  createExportCompetitionReportHandler({ prisma: () => prisma, now: () => now }),
);

async function headersFor(user: { id: string; systemRole: string }) {
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    now,
    userAgent: "Vitest",
  });
  return { cookie: `${SESSION_COOKIE}=${session.token}` };
}

it("exports scored teams and inter-school rate to authorized organizers only", async () => {
  const fixture = await createRoundResultsFixture(prisma, now);
  const factories = createTestFactories(prisma);
  const [teamA, teamB, teamC] = fixture.teams;
  const universityA = await prisma.university.findUniqueOrThrow({
    where: { id: fixture.student.universityId! },
  });
  const universityB = await factories.university();

  const memberA = await factories.user({ universityId: universityA.id });
  const memberA2 = await factories.user({ universityId: universityA.id });
  const memberB = await factories.user({ universityId: universityB.id });
  const memberC = await factories.user({ universityId: universityB.id });
  await prisma.teamMember.createMany({
    data: [
      {
        competitionId: fixture.competition.id,
        teamId: teamB!.id,
        userId: memberA.id,
        universityId: universityA.id,
        role: "LEADER",
      },
      {
        competitionId: fixture.competition.id,
        teamId: teamB!.id,
        userId: memberA2.id,
        universityId: universityA.id,
        role: "MEMBER",
      },
      {
        competitionId: fixture.competition.id,
        teamId: teamB!.id,
        userId: memberB.id,
        universityId: universityB.id,
        role: "MEMBER",
      },
      {
        competitionId: fixture.competition.id,
        teamId: teamC!.id,
        userId: memberC.id,
        universityId: universityB.id,
        role: "LEADER",
      },
    ],
  });
  await prisma.team.update({ where: { id: teamA!.id }, data: { name: "@SUM(1,1)" } });
  await prisma.competitionResult.create({
    data: {
      competitionId: fixture.competition.id,
      roundId: fixture.round.id,
      teamId: teamA!.id,
      outcome: "AWARDED",
      awardTitle: "Giải Nhất",
      status: "STAGED",
    },
  });

  const base = `http://localhost/api/v1/organizer/competitions/${fixture.competition.id}/exports/report.xlsx?roundId=${fixture.round.id}`;
  const context = { params: Promise.resolve({ competitionId: fixture.competition.id }) };
  const response = await route(
    new Request(base, { headers: await headersFor(fixture.organizer) }),
    context,
  );

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe(
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  expect(response.headers.get("content-disposition")).toBe('attachment; filename="report.xlsx"');
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");

  const workbook = new ExcelJS.Workbook();
  const downloadedBuffer = Buffer.from(await response.arrayBuffer());
  // ExcelJS declares a legacy Buffer type; Node's generic Buffer is byte-compatible.
  await workbook.xlsx.load(downloadedBuffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  const overview = workbook.getWorksheet("Tổng quan")!;
  expect(overview.getCell("B4").value).toBe(3);
  expect(overview.getCell("B5").value).toBe(1);
  expect(overview.getCell("B6").value).toBeCloseTo(1 / 3);
  const details = workbook.getWorksheet("Chi tiết đội")!;
  const rows = details.getRows(2, 3)!;
  const interSchoolRow = rows.find((row) => row.getCell(1).value === "'@SUM(1,1)");
  expect(interSchoolRow?.getCell(2).value).toBe(universityA.name);
  expect(interSchoolRow?.getCell(3).value).toBe("Không");
  expect(interSchoolRow?.getCell(4).value).toBe(8);
  const teamBRow = rows.find((row) => row.getCell(1).value === teamB!.name);
  expect(teamBRow?.getCell(2).value).toContain(universityA.name);
  expect(teamBRow?.getCell(2).value).toContain(universityB.name);
  expect(teamBRow?.getCell(2).text.split(", ")).toHaveLength(2);
  expect(teamBRow?.getCell(3).value).toBe("Có");

  const studentResponse = await route(
    new Request(base, { headers: await headersFor(fixture.student) }),
    context,
  );
  expect(studentResponse.status).toBe(404);
  expect(await studentResponse.json()).toMatchObject({ errorCode: "NOT_FOUND" });

  const otherOrganizer = await factories.user({ systemRole: "STAFF" });
  const otherUnit = await factories.organizerUnit({ contactUserId: otherOrganizer.id });
  await prisma.organizerMember.create({
    data: { organizerUnitId: otherUnit.id, userId: otherOrganizer.id, role: "LEAD" },
  });
  const unauthorized = await route(
    new Request(base, { headers: await headersFor(otherOrganizer) }),
    context,
  );
  expect(unauthorized.status).toBe(404);
  expect(await unauthorized.json()).toMatchObject({ errorCode: "NOT_FOUND" });

  const missingRound = await route(
    new Request(
      `http://localhost/api/v1/organizer/competitions/${fixture.competition.id}/exports/report.xlsx?roundId=018f0000-0000-7000-8000-000000000001`,
      { headers: await headersFor(fixture.organizer) },
    ),
    context,
  );
  expect(missingRound.status).toBe(404);
  expect(await missingRound.json()).toMatchObject({ errorCode: "NOT_FOUND" });
});
