import { type Principal } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { apiRoute } from "@/lib/api/route";
import { createListCompetitionJudgesHandler } from "./judges-handlers";
import { listCompetitionJudgesEndpoint } from "./judges-endpoints";

const now = new Date("2026-12-17T12:00:00.000Z");
let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t061_api97");
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

describe("API-97 competition judges on PostgreSQL", () => {
  it("joins accepted identity, derives coiDeclared from the marker, and hides PENDING identity", async () => {
    const factories = createTestFactories(db.prisma);
    const university = await factories.university();
    const organizer = await factories.user();
    const judge = await factories.user({ email: "judge@example.test", fullName: "Judge Name" });
    const unit = await db.prisma.organizerUnit.create({
      data: {
        universityId: university.id,
        name: "Approved organizer unit",
        unitType: "CLUB",
        status: "APPROVED",
        contactUserId: organizer.id,
        contactName: "Organizer",
        contactEmail: organizer.email,
        members: { create: { userId: organizer.id, addedById: organizer.id, role: "LEAD" } },
      },
    });
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
    });
    const accepted = await db.prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: judge.email,
        tokenHash: "1".repeat(64),
        status: "ACCEPTED",
        invitedById: organizer.id,
        acceptedById: judge.id,
        acceptedAt: now,
        coiDeclaredAt: now,
      },
    });
    const pending = await db.prisma.invitation.create({
      data: {
        kind: "JUDGE",
        competitionId: competition.id,
        email: "private-invitee@example.test",
        tokenHash: "2".repeat(64),
        invitedById: organizer.id,
      },
    });
    const authorizedPrincipal: Principal = {
      userId: organizer.id,
      systemRole: "STUDENT",
      grants: {
        organizerUnits: [{ organizerUnitId: unit.id, role: "LEAD" }],
        competitionOrganizers: [],
        judgeCompetitionIds: [],
        mentorCompetitionIds: [],
      },
    };
    const route = apiRoute(
      listCompetitionJudgesEndpoint,
      createListCompetitionJudgesHandler({
        prisma: () => db.prisma,
        now: () => now,
        principal: () => Promise.resolve(authorizedPrincipal),
      }),
    );
    const response = await route(
      new Request(`http://localhost/api/v1/organizer/competitions/${competition.id}/judges`),
      { params: Promise.resolve({ competitionId: competition.id }) },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      invitationId: string;
      judgeId: string | null;
      name: string | null;
      invitationStatus: string;
      coiDeclared: boolean;
      conflictTeamIds: string[];
      assignmentCount: number;
    }[];
    expect(body).toEqual([
      {
        invitationId: accepted.id,
        judgeId: judge.id,
        name: judge.fullName,
        invitationStatus: "ACCEPTED",
        coiDeclared: true,
        conflictTeamIds: [],
        conflictFaculties: [],
        facultyReviews: [],
        assignmentCount: 0,
        openAssignmentCount: 0,
      },
      {
        invitationId: pending.id,
        judgeId: null,
        name: null,
        invitationStatus: "PENDING",
        coiDeclared: false,
        conflictTeamIds: [],
        conflictFaculties: [],
        facultyReviews: [],
        assignmentCount: 0,
        openAssignmentCount: 0,
      },
    ]);
    expect(JSON.stringify(body)).not.toContain("private-invitee@example.test");
  });
});
