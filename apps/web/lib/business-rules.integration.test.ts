// T-120: ca vi phạm của QT2, QT9, QT11 chưa có test trên PostgreSQL thật (xem docs/project/ma-tran-kiem-thu-t120.md).
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { updateTakeawayCardVisibilityEndpoint } from "@/lib/me/profile-endpoints";
import { createUpdateTakeawayCardVisibilityHandler } from "@/lib/me/profile-handlers";
import {
  createOrganizerCompetitionEndpoint,
  updateOrganizerCompetitionEndpoint,
} from "@/lib/organizer/competitions/endpoints";
import {
  createCreateOrganizerCompetitionHandler,
  createUpdateOrganizerCompetitionHandler,
} from "@/lib/organizer/competitions/handlers";
import { updateOrganizerRoundStatusEndpoint } from "@/lib/organizer/rounds/endpoints";
import { createUpdateOrganizerRoundStatusHandler } from "@/lib/organizer/rounds/handlers";

const ORIGIN = "http://localhost:3000";
const NOW = new Date("2026-12-17T12:00:00.000Z");
const HOUR_MS = 3_600_000;
const hoursFromNow = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS);

let db: IsolatedTestDatabase;
let factories: TestFactories;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t120");
  factories = createTestFactories(db.prisma);
}, 120_000);
beforeEach(async () => db.reset());
afterAll(async () => db?.drop());

const deps = { prisma: () => db.prisma, now: () => NOW };

async function login(user: { id: string; systemRole: string }) {
  await factories.consentRecord({
    userId: user.id,
    policyVersion: CONSENT_POLICY_VERSION,
    grantedAt: NOW,
  });
  const { token } = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest",
    now: NOW,
  });
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    [CSRF_HEADER]: deriveCsrfToken(token),
    "content-type": "application/json",
  };
}

const jsonRequest = (
  method: string,
  path: string,
  headers: Record<string, string>,
  body: unknown,
) => new Request(`${ORIGIN}${path}`, { method, headers, body: JSON.stringify(body) });

async function expectError(response: Response, status: number, errorCode: string) {
  expect(await response.json()).toMatchObject({ errorCode });
  expect(response.status).toBe(status);
}

async function organizerFixture(status = "APPROVED") {
  const user = await factories.user();
  const unit = await factories.organizerUnit({ contactUserId: user.id, status });
  await db.prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: user.id, role: "LEAD" },
  });
  return { user, unit, headers: await login(user) };
}

describe("QT2: đơn vị tổ chức", () => {
  const createRoute = apiRoute(
    createOrganizerCompetitionEndpoint,
    createCreateOrganizerCompetitionHandler(deps),
  );
  const updateRoute = apiRoute(
    updateOrganizerCompetitionEndpoint,
    createUpdateOrganizerCompetitionHandler(deps),
  );

  it("đơn vị PENDING tạo cuộc thi: 403 UNIT_NOT_APPROVED, không ghi cuộc thi", async () => {
    const { unit, headers } = await organizerFixture("PENDING");

    const response = await createRoute(
      jsonRequest("POST", "/api/v1/organizer/competitions", headers, {
        unitId: unit.id,
        template: "HACKATHON_48H",
        title: "Cuộc thi của đơn vị chờ duyệt",
        slug: "don-vi-cho-duyet",
        field: "AI & Data",
        registrationDeadline: "2027-01-01T12:00:00.000Z",
        teamSizeMin: 2,
        teamSizeMax: 5,
        minUniversities: 2,
        rounds: [
          {
            name: "Vòng 1",
            opensAt: "2027-01-02T12:00:00.000Z",
            deadlineAt: "2027-01-03T12:00:00.000Z",
            judgingDeadlineAt: "2027-01-04T12:00:00.000Z",
          },
        ],
        rubric: [
          { name: "Tác động", description: null, priority: 1 },
          { name: "Khả thi", description: null, priority: 2 },
          { name: "Sáng tạo", description: null, priority: 3 },
        ],
        dropPrompt: "Tìm đồng đội để xây dựng sản phẩm.",
        dropQuestions: ["Bạn có thế mạnh gì?"],
        dropSchedule: [{ startsAt: "2027-01-02T13:00:00.000Z" }],
      }),
    );

    await expectError(response, 403, "UNIT_NOT_APPROVED");
    expect(await db.prisma.competition.count()).toBe(0);
  });

  it("BTC đơn vị A sửa cuộc thi của đơn vị B: 404 NOT_FOUND; BTC đơn vị B sửa được", async () => {
    const unitA = await organizerFixture();
    const unitB = await organizerFixture();
    const competition = await factories.competition({
      organizerUnitId: unitB.unit.id,
      createdById: unitB.user.id,
      status: "DRAFT",
      title: "Tên ban đầu",
    });
    const rename = (headers: Record<string, string>, title: string) =>
      updateRoute(
        jsonRequest("PATCH", `/api/v1/organizer/competitions/${competition.id}`, headers, {
          title,
        }),
        { params: Promise.resolve({ competitionId: competition.id }) },
      );
    const currentTitle = async () =>
      (await db.prisma.competition.findUniqueOrThrow({ where: { id: competition.id } })).title;

    await expectError(await rename(unitA.headers, "Bị đơn vị khác sửa"), 404, "NOT_FOUND");
    expect(await currentTitle()).toBe("Tên ban đầu");

    expect((await rename(unitB.headers, "Tên mới")).status).toBe(200);
    expect(await currentTitle()).toBe("Tên mới");
  });
});

describe("QT9: mỗi bài nộp cần ít nhất 2 Giám khảo hợp lệ", () => {
  const roundStatusRoute = apiRoute(
    updateOrganizerRoundStatusEndpoint,
    createUpdateOrganizerRoundStatusHandler(deps),
  );

  it("bài chỉ có 1 Giám khảo thì không mở chấm được; đủ 2 người thì mở được", async () => {
    const { user: organizer, unit, headers } = await organizerFixture();
    const competition = await factories.competition({
      organizerUnitId: unit.id,
      createdById: organizer.id,
      status: "PUBLISHED",
    });
    const round = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 1,
        name: "Vòng 1",
        status: "CLOSED",
        opensAt: hoursFromNow(-48),
        submissionDeadline: hoursFromNow(-1),
        judgingDeadline: hoursFromNow(48),
      },
    });
    const team = await db.prisma.team.create({
      data: { competitionId: competition.id, name: "Đội có bài nộp", source: "DIRECT" },
    });
    const submission = await db.prisma.submission.create({
      data: {
        teamId: team.id,
        roundId: round.id,
        status: "SUBMITTED",
        submittedVersionNo: 1,
        submittedAt: hoursFromNow(-2),
        officialLinkCheck: { version: 1, links: [] },
      },
    });
    await db.prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        source: "OFFICIAL",
        createdById: organizer.id,
        content: { linksSnapshot: [], filesSnapshot: [] },
      },
    });
    const assignEligibleJudge = async (tokenHash: string) => {
      const judge = await factories.user();
      await db.prisma.invitation.create({
        data: {
          kind: "JUDGE",
          competitionId: competition.id,
          email: judge.email,
          tokenHash,
          status: "ACCEPTED",
          invitedById: organizer.id,
          acceptedById: judge.id,
          acceptedAt: NOW,
          coiDeclaredAt: NOW,
          expiresAt: hoursFromNow(168),
        },
      });
      await db.prisma.judgeAssignment.create({
        data: {
          competitionId: competition.id,
          roundId: round.id,
          submissionId: submission.id,
          judgeId: judge.id,
          assignedById: organizer.id,
        },
      });
    };
    const openJudging = () =>
      roundStatusRoute(
        jsonRequest("PATCH", `/api/v1/organizer/rounds/${round.id}/status`, headers, {
          status: "JUDGING",
        }),
        { params: Promise.resolve({ roundId: round.id }) },
      );
    const roundStatus = async () =>
      (await db.prisma.round.findUniqueOrThrow({ where: { id: round.id } })).status;

    await assignEligibleJudge("1".repeat(64));
    await expectError(await openJudging(), 409, "MIN_JUDGES_REQUIRED");
    expect(await roundStatus()).toBe("CLOSED");

    await assignEligibleJudge("2".repeat(64));
    expect((await openJudging()).status).toBe(200);
    expect(await roundStatus()).toBe("JUDGING");
  });
});

describe("QT11: Thẻ tổng kết mặc định riêng tư", () => {
  const visibilityRoute = apiRoute(
    updateTakeawayCardVisibilityEndpoint,
    createUpdateTakeawayCardVisibilityHandler(deps),
  );

  it("người khác đổi quyền xem thẻ nhận 404 và thẻ vẫn riêng tư; chủ thẻ đổi được", async () => {
    const owner = await factories.user();
    const stranger = await factories.user();
    const card = await db.prisma.takeawayCard.create({
      data: { userId: owner.id, prompt: "Đề bài", ownStatement: "Nhận định của tôi" },
    });
    expect(card.isPublic).toBe(false);
    const publish = async (user: { id: string; systemRole: string }) =>
      visibilityRoute(
        jsonRequest("PATCH", `/api/v1/me/takeaway-cards/${card.id}`, await login(user), {
          isPublic: true,
        }),
        { params: Promise.resolve({ cardId: card.id }) },
      );
    const isPublic = async () =>
      (await db.prisma.takeawayCard.findUniqueOrThrow({ where: { id: card.id } })).isPublic;

    await expectError(await publish(stranger), 404, "NOT_FOUND");
    expect(await isPublic()).toBe(false);

    expect((await publish(owner)).status).toBe(200);
    expect(await isPublic()).toBe(true);
  });
});
