// T-094: API-42, API-43, API-44, API-160 trên PostgreSQL thật, gồm các ca đặt lịch đồng thời.
import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { getJudgeMentorHistoryStatuses } from "@/lib/judging/mentor-history";

import {
  availableMentorSlotsSchema,
  cancelTeamMentorBookingEndpoint,
  createTeamMentorBookingEndpoint,
  listAvailableMentorSlotsEndpoint,
  listTeamMentorBookingsEndpoint,
  listTeamMentorFeedbacksEndpoint,
  teamMentorBookingsSchema,
  teamMentorFeedbacksSchema,
} from "./team-endpoints";
import {
  createCancelTeamMentorBookingHandler,
  createCreateTeamMentorBookingHandler,
  createListAvailableMentorSlotsHandler,
  createListTeamMentorBookingsHandler,
  createListTeamMentorFeedbacksHandler,
} from "./team-handlers";

const NOW = new Date("2026-12-22T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS);

let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t094_team_mentoring");
  prisma = db.prisma;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

const deps = { prisma: () => prisma, now: () => NOW };
const slotsRoute = apiRoute(
  listAvailableMentorSlotsEndpoint,
  createListAvailableMentorSlotsHandler(deps),
);
const bookRoute = apiRoute(
  createTeamMentorBookingEndpoint,
  createCreateTeamMentorBookingHandler(deps),
);
const cancelRoute = apiRoute(
  cancelTeamMentorBookingEndpoint,
  createCancelTeamMentorBookingHandler(deps),
);
const bookingsRoute = apiRoute(
  listTeamMentorBookingsEndpoint,
  createListTeamMentorBookingsHandler(deps),
);
const feedbacksRoute = apiRoute(
  listTeamMentorFeedbacksEndpoint,
  createListTeamMentorFeedbacksHandler(deps),
);

interface Auth {
  readonly cookie: string;
  readonly csrf: string;
}

async function login(user: { id: string; systemRole: string }): Promise<Auth> {
  await prisma.consentRecord.create({
    data: {
      userId: user.id,
      policyVersion: CONSENT_POLICY_VERSION,
      purpose: "CORE_PROCESSING",
      grantedAt: NOW,
    },
  });
  const session = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    now: NOW,
    userAgent: "vitest",
  });
  return {
    cookie: `${SESSION_COOKIE}=${session.token}`,
    csrf: deriveCsrfToken(session.token),
  };
}

function send(method: string, auth: Auth, body?: unknown, query = "") {
  return new Request(`http://localhost/api/v1/test${query}`, {
    method,
    headers: {
      cookie: auth.cookie,
      "x-csrf-token": auth.csrf,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

const book = (auth: Auth, teamId: string, slotId: string) =>
  bookRoute(send("POST", auth, { slotId }), { params: Promise.resolve({ teamId }) });
const cancel = (auth: Auth, teamId: string, bookingId: string) =>
  cancelRoute(send("DELETE", auth), { params: Promise.resolve({ teamId, bookingId }) });
async function errorCode(response: Response) {
  return ((await response.json()) as { errorCode?: string }).errorCode;
}
async function bookedId(response: Response) {
  expect(response.status).toBe(201);
  return ((await response.json()) as { bookingId: string }).bookingId;
}

async function setup(quota = 2) {
  const f = createTestFactories(prisma);
  const university = await f.university();
  const mentor = await f.user({ fullName: "Cố vấn A", systemRole: "STAFF" });
  const unit = await f.organizerUnit({ contactUserId: mentor.id });
  const competition = await f.competition({
    organizerUnitId: unit.id,
    createdById: mentor.id,
    status: "PUBLISHED",
  });
  const round = await prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      opensAt: at(-24),
      submissionDeadline: at(48),
      status: "OPEN",
      mentoringEnabled: true,
      mentorSessionsPerTeam: quota,
    },
  });
  const invitation = await prisma.invitation.create({
    data: {
      kind: "MENTOR",
      competitionId: competition.id,
      email: mentor.email,
      tokenHash: `t094-${mentor.id}`,
      invitedById: mentor.id,
      status: "ACCEPTED",
      acceptedById: mentor.id,
      acceptedAt: NOW,
      expiresAt: at(168),
    },
  });
  const makeTeam = async (name: string) => {
    const team = await prisma.team.create({
      data: { competitionId: competition.id, name, source: "DIRECT" },
    });
    const addMember = async (role: "LEADER" | "MEMBER") => {
      const user = await f.user({ universityId: university.id });
      await prisma.teamMember.create({
        data: {
          teamId: team.id,
          competitionId: competition.id,
          userId: user.id,
          universityId: university.id,
          role,
        },
      });
      return { userId: user.id, auth: await login(user) };
    };
    return { id: team.id, leader: await addMember("LEADER"), member: await addMember("MEMBER") };
  };
  const makeSlot = async (
    hours: number,
    patch: { roundId?: string | null; isCancelled?: boolean } = {},
  ) =>
    (
      await prisma.mentorSlot.create({
        data: {
          competitionId: competition.id,
          roundId: round.id,
          mentorId: mentor.id,
          startsAt: at(hours),
          endsAt: at(hours + 1),
          meetingLink: "https://meet.example.com/t094",
          ...patch,
        },
      })
    ).id;
  const listSlots = (auth: Auth, query = "") =>
    slotsRoute(send("GET", auth, undefined, query), {
      params: Promise.resolve({ competitionId: competition.id }),
    });
  return {
    mentor,
    competition,
    round,
    invitation,
    makeSlot,
    listSlots,
    team: await makeTeam("Đội Một"),
    rival: await makeTeam("Đội Hai"),
  };
}

const activeCount = (where: { teamId?: string; slotId?: string }) =>
  prisma.mentorBooking.count({ where: { ...where, status: { in: ["BOOKED", "DONE"] } } });

describe("T-094 đội đặt lịch cố vấn", () => {
  let s: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    s = await setup();
  });

  it("API-42 chỉ trả khung giờ đặt được và số buổi còn lại, không lộ liên kết họp", async () => {
    const free = await s.makeSlot(2);
    const shared = await s.makeSlot(3, { roundId: null });
    await s.makeSlot(-1);
    await s.makeSlot(4, { isCancelled: true });
    const taken = await s.makeSlot(5);
    await bookedId(await book(s.team.member.auth, s.team.id, taken));

    const response = await s.listSlots(s.team.leader.auth);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).not.toContain("meet.example.com");
    const body = availableMentorSlotsSchema.parse(JSON.parse(text));
    expect(body.teamId).toBe(s.team.id);
    expect(body.slots.map((slot) => slot.slotId)).toEqual([free, shared]);
    expect(body.slots[1]?.roundId).toBe(s.round.id);
    expect(body.rounds).toEqual([
      {
        roundId: s.round.id,
        roundName: "Vòng 1",
        maxSessions: 2,
        usedSessions: 1,
        remainingSessions: 1,
      },
    ]);

    const ranged = availableMentorSlotsSchema.parse(
      await (await s.listSlots(s.team.leader.auth, `?from=${at(2.5).toISOString()}`)).json(),
    );
    expect(ranged.slots.map((slot) => slot.slotId)).toEqual([shared]);
  });

  it("đặt khung giờ chung ghi vòng đang OPEN, báo cho đội và Cố vấn, ghi audit", async () => {
    const slotId = await s.makeSlot(2, { roundId: null });
    const response = await book(s.team.member.auth, s.team.id, slotId);
    const id = await bookedId(response);
    const row = await prisma.mentorBooking.findUniqueOrThrow({ where: { id } });
    expect(row).toMatchObject({
      roundId: s.round.id,
      status: "BOOKED",
      bookedById: s.team.member.userId,
    });
    const events = await prisma.outboxEvent.findMany({ where: { aggregateId: s.team.id } });
    const recipients = events.flatMap(
      (event) => (event.payload as { recipientIds: string[] }).recipientIds,
    );
    expect(new Set(recipients)).toEqual(
      new Set([s.mentor.id, s.team.leader.userId, s.team.member.userId]),
    );
    expect(
      await prisma.auditLog.count({ where: { targetId: id, action: "MENTOR_BOOKING_CREATED" } }),
    ).toBe(1);
  });

  it("hai đội đặt cùng khung giờ đồng thời: đúng một đội được", async () => {
    const slotId = await s.makeSlot(2);
    const responses = await Promise.all([
      book(s.team.leader.auth, s.team.id, slotId),
      book(s.rival.leader.auth, s.rival.id, slotId),
      book(s.team.member.auth, s.team.id, slotId),
      book(s.rival.member.auth, s.rival.id, slotId),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
    for (const response of responses.filter((r) => r.status === 409)) {
      expect(await errorCode(response)).toBe("CONFLICT");
    }
    expect(await activeCount({ slotId })).toBe(1);
  });

  it("một đội đặt nhiều khung giờ đồng thời không vượt hạn mức", async () => {
    const slotIds = await Promise.all([2, 3, 4, 5, 6].map((hours) => s.makeSlot(hours)));
    const responses = await Promise.all(
      slotIds.map((slotId, index) =>
        book(index % 2 === 0 ? s.team.leader.auth : s.team.member.auth, s.team.id, slotId),
      ),
    );
    expect(responses.map((r) => r.status).sort()).toEqual([201, 201, 409, 409, 409]);
    for (const response of responses.filter((r) => r.status === 409)) {
      expect(await errorCode(response)).toBe("MENTOR_QUOTA_EXCEEDED");
    }
    expect(await activeCount({ teamId: s.team.id })).toBe(2);
  });

  it("không đặt hai buổi trùng giờ, kể cả đồng thời; buổi nối tiếp thì được", async () => {
    const [first, overlapping, adjacent] = [
      await s.makeSlot(2),
      await s.makeSlot(2.5),
      await s.makeSlot(3),
    ];
    const responses = await Promise.all([
      book(s.team.leader.auth, s.team.id, first),
      book(s.team.member.auth, s.team.id, overlapping),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    await prisma.mentorBooking.deleteMany({ where: { teamId: s.team.id } });

    const firstId = await bookedId(await book(s.team.leader.auth, s.team.id, first));
    expect(await errorCode(await book(s.team.leader.auth, s.team.id, overlapping))).toBe(
      "CONFLICT",
    );
    const list = availableMentorSlotsSchema.parse(
      await (await s.listSlots(s.team.leader.auth)).json(),
    );
    expect(list.slots.map((slot) => slot.slotId)).toEqual([adjacent]);
    await bookedId(await book(s.team.leader.auth, s.team.id, adjacent));

    // Hủy buổi đang trùng (và buổi nối tiếp cũng giao với khung 2,5 giờ) thì đặt lại được.
    await prisma.mentorBooking.updateMany({
      where: { teamId: s.team.id, id: { not: firstId } },
      data: { status: "CANCELLED" },
    });
    expect((await cancel(s.team.leader.auth, s.team.id, firstId)).status).toBe(204);
    await bookedId(await book(s.team.leader.auth, s.team.id, overlapping));
  });

  it("buổi DONE vẫn tính hạn mức; hủy trả lại lượt và khung giờ", async () => {
    const [first, second, third] = [await s.makeSlot(2), await s.makeSlot(3), await s.makeSlot(4)];
    const doneId = await bookedId(await book(s.team.leader.auth, s.team.id, first));
    await prisma.mentorBooking.update({ where: { id: doneId }, data: { status: "DONE" } });
    const secondId = await bookedId(await book(s.team.leader.auth, s.team.id, second));
    expect(await errorCode(await book(s.team.leader.auth, s.team.id, third))).toBe(
      "MENTOR_QUOTA_EXCEEDED",
    );

    expect((await cancel(s.team.member.auth, s.team.id, secondId)).status).toBe(204);
    expect((await cancel(s.team.member.auth, s.team.id, secondId)).status).toBe(204);
    expect(
      await prisma.auditLog.count({
        where: { targetId: secondId, action: "MENTOR_BOOKING_CANCELLED" },
      }),
    ).toBe(1);
    await bookedId(await book(s.rival.leader.auth, s.rival.id, second));
    await bookedId(await book(s.team.leader.auth, s.team.id, third));
  });

  it("không hủy được buổi DONE hoặc đã tới giờ, giữ lịch sử QT9", async () => {
    const id = await bookedId(await book(s.team.leader.auth, s.team.id, await s.makeSlot(2)));
    await prisma.mentorBooking.update({ where: { id }, data: { status: "DONE" } });
    expect((await cancel(s.team.leader.auth, s.team.id, id)).status).toBe(409);

    const slotId = await s.makeSlot(3);
    const started = await bookedId(await book(s.team.leader.auth, s.team.id, slotId));
    await prisma.mentorSlot.update({ where: { id: slotId }, data: { startsAt: at(0) } });
    expect(await errorCode(await cancel(s.team.leader.auth, s.team.id, started))).toBe("CONFLICT");
    expect(
      await getJudgeMentorHistoryStatuses(prisma, {
        competitionId: s.competition.id,
        judgeId: s.mentor.id,
        teamId: s.team.id,
      }),
    ).toEqual(["DONE", "BOOKED"]);
  });

  it("người ngoài đội và thành viên đã rời nhận 404 ở mọi API", async () => {
    const slotId = await s.makeSlot(2);
    const id = await bookedId(await book(s.team.leader.auth, s.team.id, slotId));
    const outsider = s.rival.leader.auth;
    const context = { params: Promise.resolve({ teamId: s.team.id }) };
    const other = await s.makeSlot(3);
    const attempts = async (auth: Auth) => [
      (await book(auth, s.team.id, other)).status,
      (await cancel(auth, s.team.id, id)).status,
      (await bookingsRoute(send("GET", auth), context)).status,
      (await feedbacksRoute(send("GET", auth), context)).status,
    ];
    expect(await attempts(outsider)).toEqual([404, 404, 404, 404]);
    // Dùng đúng đội của mình nhưng mã lịch của đội khác.
    expect((await cancel(outsider, s.rival.id, id)).status).toBe(404);

    await prisma.teamMember.updateMany({
      where: { userId: s.team.member.userId },
      data: { leftAt: NOW },
    });
    expect(await attempts(s.team.member.auth)).toEqual([404, 404, 404, 404]);
    expect((await s.listSlots(s.team.member.auth)).status).toBe(404);
  });

  it("từ chối khung giờ của cuộc thi khác, đã hủy hoặc đã bắt đầu", async () => {
    const foreign = await setup();
    const auth = s.team.leader.auth;
    expect((await book(auth, s.team.id, await foreign.makeSlot(2))).status).toBe(404);
    expect((await book(auth, s.team.id, await s.makeSlot(2, { isCancelled: true }))).status).toBe(
      409,
    );
    expect((await book(auth, s.team.id, await s.makeSlot(0))).status).toBe(409);
  });

  it("từ chối khi vòng đóng, tắt cố vấn, đội đã rút hoặc chưa được đi tiếp", async () => {
    const slotId = await s.makeSlot(2);
    const attempt = async () => errorCode(await book(s.team.leader.auth, s.team.id, slotId));
    const updateRound = (data: { status?: string; mentoringEnabled?: boolean; seq?: number }) =>
      prisma.round.update({ where: { id: s.round.id }, data });

    await updateRound({ status: "CLOSED" });
    expect(await attempt()).toBe("ROUND_NOT_OPEN");
    await updateRound({ status: "OPEN", mentoringEnabled: false });
    expect(await attempt()).toBe("CONFLICT");
    await updateRound({ mentoringEnabled: true, seq: 2 });
    expect(await attempt()).toBe("ROUND_NOT_OPEN");
    await updateRound({ seq: 1 });
    await prisma.team.update({ where: { id: s.team.id }, data: { status: "WITHDRAWN" } });
    expect(await attempt()).toBe("ROUND_NOT_OPEN");
    const list = availableMentorSlotsSchema.parse(
      await (await s.listSlots(s.team.leader.auth)).json(),
    );
    expect(list).toMatchObject({ rounds: [], slots: [] });
  });

  it("QT9: không đặt được Cố vấn đang được phân công chấm đội, không lộ lý do", async () => {
    const slotId = await s.makeSlot(2);
    const submission = await prisma.submission.create({
      data: { teamId: s.team.id, roundId: s.round.id },
    });
    await prisma.judgeAssignment.create({
      data: {
        competitionId: s.competition.id,
        roundId: s.round.id,
        submissionId: submission.id,
        judgeId: s.mentor.id,
        assignedById: s.mentor.id,
      },
    });
    const response = await book(s.team.leader.auth, s.team.id, slotId);
    expect(response.status).toBe(409);
    expect(await response.text()).not.toMatch(/giám khảo|chấm/i);
    const list = availableMentorSlotsSchema.parse(
      await (await s.listSlots(s.team.leader.auth)).json(),
    );
    expect(list.slots).toEqual([]);
    // Đội khác không bị ảnh hưởng.
    await bookedId(await book(s.rival.leader.auth, s.rival.id, slotId));
  });

  it("Cố vấn đã bị rút không còn nhận lịch", async () => {
    const slotId = await s.makeSlot(2);
    await prisma.invitation.update({
      where: { id: s.invitation.id },
      data: { status: "REVOKED", revokedAt: NOW, revokedById: s.mentor.id },
    });
    expect((await book(s.team.leader.auth, s.team.id, slotId)).status).toBe(409);
  });

  it("API-160 phân trang, lọc trạng thái, ẩn địa điểm lịch đã hủy; API-44 trả góp ý của đội", async () => {
    const auth = s.team.leader.auth;
    const cancelled = await bookedId(await book(auth, s.team.id, await s.makeSlot(2)));
    await cancel(auth, s.team.id, cancelled);
    const kept = await bookedId(await book(auth, s.team.id, await s.makeSlot(3)));
    await prisma.mentorBooking.update({ where: { id: kept }, data: { status: "DONE" } });
    await prisma.mentorFeedback.create({
      data: {
        bookingId: kept,
        mentorId: s.mentor.id,
        teamId: s.team.id,
        content: "Làm rõ số liệu",
      },
    });
    const context = { params: Promise.resolve({ teamId: s.team.id }) };
    const list = async (query: string) =>
      teamMentorBookingsSchema.parse(
        await (await bookingsRoute(send("GET", auth, undefined, query), context)).json(),
      );

    const page = await list("?size=1");
    expect(page.meta).toMatchObject({ total: 2, totalPages: 2 });
    expect(page.data[0]).toMatchObject({
      bookingId: kept,
      mentorName: "Cố vấn A",
      location: "https://meet.example.com/t094",
    });
    const filtered = await list("?status=CANCELLED");
    expect(filtered.data).toEqual([
      expect.objectContaining({ bookingId: cancelled, location: null }),
    ]);

    const feedbacks = teamMentorFeedbacksSchema.parse(
      await (await feedbacksRoute(send("GET", auth), context)).json(),
    );
    expect(feedbacks).toEqual([
      expect.objectContaining({ bookingId: kept, content: "Làm rõ số liệu" }),
    ]);
  });
});
