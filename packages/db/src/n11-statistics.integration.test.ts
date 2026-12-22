import { afterAll, beforeAll, expect, it } from "vitest";

import { getCompetitionN11Sources, getSystemN11Sources } from "./n11-statistics";
import { createTestDatabase, type TestDatabase } from "./testing";

let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase("it_t096_n11");
}, 120_000);
afterAll(async () => db?.drop());

it("runs the fixed-count N11 aggregate queries for empty and competition cohorts", async () => {
  const owner = await db.prisma.user.create({
    data: {
      email: "t096-empty@example.com",
      fullName: "T096 owner",
      authProvider: "GOOGLE",
      providerSubject: "t096:empty",
      verificationStatus: "UNVERIFIED",
    },
  });
  const university = await db.prisma.university.create({
    data: { code: "T096EMPTY", name: "T096 Empty University" },
  });
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: "T096 empty unit",
      unitType: "CLUB",
      contactUserId: owner.id,
      contactName: "T096 owner",
      contactEmail: "t096-unit@example.com",
      status: "APPROVED",
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "t096-empty-stats",
      title: "T096 empty stats",
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T00:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });

  await expect(getCompetitionN11Sources(db.prisma, competition.id)).resolves.toMatchObject({
    dropToTeam: { numerator: 0, denominator: 0 },
    firstSubmitValid: { numerator: 0, denominator: 0 },
    reports: { reportCount: 0, messageCount: 0 },
    universities: [],
    firstSubmitLegacyUnknown: 0,
    firstSubmitUnobservable: 0,
    dropTeamsExcludedMissingSource: 0,
    setup: { status: "DRAFT", firstPublishedAt: null },
  });
  await expect(getSystemN11Sources(db.prisma, undefined, undefined)).resolves.toMatchObject({
    dropToTeam: { numerator: 0, denominator: 0 },
    firstSubmitValid: { numerator: 0, denominator: 0 },
    reports: { reportCount: 0, messageCount: 0 },
    universities: [],
    teamsByPair: [],
    setupCompetitions: [{ status: "DRAFT", firstPublishedAt: null }],
  });
});
