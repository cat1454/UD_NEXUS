import type { ErrorBody } from "@ud-nexus/core";
import { type PrismaClient } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth/session";

import { adminN11StatsEndpoint } from "./endpoints";
import { createAdminN11StatsHandler } from "./handlers";
import { organizerCompetitionStatsEndpoint } from "@/lib/organizer/competition-stats/endpoints";
import { createOrganizerCompetitionStatsHandler } from "@/lib/organizer/competition-stats/handlers";

const NOW = new Date("2026-12-20T12:00:00.000Z");
const ORIGIN = "http://localhost:3000";
let db: IsolatedTestDatabase;
let prisma: PrismaClient;
let adminCookie: string;
let studentCookie: string;
let organizerCookie: string;
let competitionId: string;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t096_api");
  prisma = db.prisma;
  await db.reset();
  const university = await prisma.university.create({
    data: { code: "T096API", name: "T096 API University" },
  });
  const admin = await prisma.user.create({
    data: {
      email: "admin-t096@example.com",
      fullName: "T096 admin",
      authProvider: "GOOGLE",
      providerSubject: "t096:admin",
      systemRole: "ADMIN",
      verificationStatus: "MANUALLY_VERIFIED",
    },
  });
  const student = await prisma.user.create({
    data: {
      email: "student-t096@example.com",
      fullName: "T096 student",
      authProvider: "GOOGLE",
      providerSubject: "t096:student",
      systemRole: "STUDENT",
      verificationStatus: "MANUALLY_VERIFIED",
      universityId: university.id,
    },
  });
  const organizer = await prisma.user.create({
    data: {
      email: "organizer-t096@example.com",
      fullName: "T096 organizer",
      authProvider: "GOOGLE",
      providerSubject: "t096:organizer",
      systemRole: "STUDENT",
      verificationStatus: "MANUALLY_VERIFIED",
      universityId: university.id,
    },
  });
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: "T096 API unit",
      unitType: "CLUB",
      contactUserId: organizer.id,
      contactName: "T096 organizer",
      contactEmail: "organizer-unit-t096@example.com",
      status: "APPROVED",
    },
  });
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: organizer.id, role: "LEAD" },
  });
  const competition = await prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "t096-api-competition",
      title: "T096 API competition",
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01T00:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      createdById: organizer.id,
    },
  });
  competitionId = competition.id;

  const session = async (user: typeof admin) => {
    const created = await createSession(prisma, {
      userId: user.id,
      systemRole: user.systemRole,
      userAgent: "vitest",
      now: NOW,
    });
    return `${SESSION_COOKIE}=${created.token}`;
  };
  adminCookie = await session(admin);
  studentCookie = await session(student);
  organizerCookie = await session(organizer);
}, 120_000);

afterAll(async () => db?.drop());

function request(path: string, cookie?: string) {
  return new Request(`${ORIGIN}${path}`, {
    headers: cookie ? { cookie } : undefined,
  });
}

const adminRoute = apiRoute(
  adminN11StatsEndpoint,
  createAdminN11StatsHandler({ prisma: () => prisma, now: () => NOW }),
);
const organizerRoute = apiRoute(
  organizerCompetitionStatsEndpoint,
  createOrganizerCompetitionStatsHandler({ prisma: () => prisma, now: () => NOW }),
);

it("API-129 returns the documented zero-sample wire shape only to system admins", async () => {
  const path = "/api/v1/admin/stats/inter-school-matrix";
  const response = await adminRoute(request(path, adminCookie));
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    period: { from: null, to: null },
    universities: [],
    pairs: [],
    metrics: {
      dropToTeamRate: { numerator: 0, denominator: 0, value: null },
      firstSubmitValidRate: { numerator: 0, denominator: 0, value: null },
      reportsPer1000Messages: { reportCount: 0, messageCount: 0, value: null },
      setupDuration: {
        meanHours: null,
        sampleSize: 0,
        draftCount: 1,
        publishedAuditMissingCount: 0,
      },
    },
  });
  const forbidden = await adminRoute(request(path, studentCookie));
  expect(forbidden.status).toBe(403);
  expect(await forbidden.json()).toMatchObject<Partial<ErrorBody>>({ errorCode: "FORBIDDEN" });
});

it("API-108 limits metrics to the owning organizer and API-129 validates inclusive ranges", async () => {
  const path = `/api/v1/organizer/competitions/${competitionId}/stats`;
  const own = await organizerRoute(request(path, organizerCookie), {
    params: Promise.resolve({ competitionId }),
  });
  expect(own.status).toBe(200);
  expect(await own.json()).toMatchObject({
    competitionId,
    metrics: {
      dropToTeamRate: { numerator: 0, denominator: 0, value: null },
      reportsPer1000Messages: { reportCount: 0, messageCount: 0, value: null },
      setupDuration: { status: "NOT_PUBLISHED", valueHours: null },
    },
  });
  const hidden = await organizerRoute(request(path, studentCookie), {
    params: Promise.resolve({ competitionId }),
  });
  expect(hidden.status).toBe(404);

  const invalidRange = await adminRoute(
    request(
      "/api/v1/admin/stats/inter-school-matrix?from=2026-12-21T00%3A00%3A00Z&to=2026-12-20T00%3A00%3A00Z",
    ),
  );
  expect(invalidRange.status).toBe(400);
  expect(await invalidRange.json()).toMatchObject<Partial<ErrorBody>>({
    errorCode: "VALIDATION_ERROR",
  });
});
