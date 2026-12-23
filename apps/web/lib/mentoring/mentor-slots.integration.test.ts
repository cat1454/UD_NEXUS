import { CONSENT_POLICY_VERSION, buildDraftVersionContent } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { requirePrincipal } from "@/lib/auth/guard";
import { createSession, deriveCsrfToken, SESSION_COOKIE } from "@/lib/auth/session";
import { getJudgeMentorHistoryStatuses } from "@/lib/judging/mentor-history";
import {
  createMentorFeedbackEndpoint,
  createMentorSlotEndpoint,
  deleteMentorSlotEndpoint,
  getMentorBookingSubmissionDraftEndpoint,
  listMentorBookingsEndpoint,
  listMentorSlotsEndpoint,
  updateMentorSlotEndpoint,
} from "./mentor-endpoints";
import {
  createCreateMentorFeedbackHandler,
  createCreateMentorSlotHandler,
  createDeleteMentorSlotHandler,
  createGetMentorBookingSubmissionDraftHandler,
  createListMentorBookingsHandler,
  createListMentorSlotsHandler,
  createUpdateMentorSlotHandler,
} from "./mentor-handlers";

const NOW = new Date("2026-12-22T10:00:00.000Z");
const HOUR_MS = 60 * 60 * 1000;
let db: TestDatabase;
let prisma: PrismaClient;

beforeAll(async () => {
  db = await createTestDatabase("it_t093_mentor_slots");
  prisma = db.prisma;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

const deps = {
  prisma: () => prisma,
  now: () => NOW,
  principal: async (client: PrismaClient, request: Request, now: Date) =>
    (await requirePrincipal(client, request, now)).principal,
};

const listSlotsRoute = apiRoute(listMentorSlotsEndpoint, createListMentorSlotsHandler(deps));
const createSlotRoute = apiRoute(createMentorSlotEndpoint, createCreateMentorSlotHandler(deps));
const updateSlotRoute = apiRoute(updateMentorSlotEndpoint, createUpdateMentorSlotHandler(deps));
const deleteSlotRoute = apiRoute(deleteMentorSlotEndpoint, createDeleteMentorSlotHandler(deps));
const listBookingsRoute = apiRoute(
  listMentorBookingsEndpoint,
  createListMentorBookingsHandler(deps),
);
const getDraftRoute = apiRoute(
  getMentorBookingSubmissionDraftEndpoint,
  createGetMentorBookingSubmissionDraftHandler(deps),
);
const createFeedbackRoute = apiRoute(
  createMentorFeedbackEndpoint,
  createCreateMentorFeedbackHandler(deps),
);

async function makeAuth(user: { id: string; systemRole: string }) {
  await prisma.consentRecord.create({
    data: {
      userId: user.id,
      policyVersion: CONSENT_POLICY_VERSION,
      purpose: "CORE_PROCESSING",
      grantedAt: NOW,
    },
  });
  const created = await createSession(prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    now: NOW,
    userAgent: "vitest",
  });
  return {
    cookie: `${SESSION_COOKIE}=${created.token}`,
    csrf: deriveCsrfToken(created.token),
  };
}

function makeRequest(
  url: string,
  method: string,
  auth: { cookie: string; csrf: string },
  body?: unknown,
) {
  const headers: Record<string, string> = { cookie: auth.cookie };
  if (method !== "GET" && method !== "HEAD") {
    headers["x-csrf-token"] = auth.csrf;
  }
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return new Request(url, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("T-093 API-114..117 mentor slots & feedback integration", () => {
  it("supports full slot lifecycle, blocks delete/edit when booked (409 SLOT_HAS_BOOKING), preserves cancelled history, serves real draft payload & links, prevents IDOR (404), enforces revoked grant checks, and records feedback + QT9 COI history", async () => {
    const f = createTestFactories(prisma);
    const mentor = await f.user({ fullName: "Cố vấn A", systemRole: "STUDENT" });
    const otherMentor = await f.user({ fullName: "Cố vấn B", systemRole: "STUDENT" });
    const student = await f.user({ fullName: "Sinh viên Đội 1", systemRole: "STUDENT" });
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
        opensAt: NOW,
        submissionDeadline: new Date(NOW.getTime() + 48 * HOUR_MS),
        status: "OPEN",
        mentoringEnabled: true,
        mentorSessionsPerTeam: 2,
      },
    });
    const team = await prisma.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội Phoenix",
        source: "DIRECT",
      },
    });

    const invitation = await prisma.invitation.create({
      data: {
        kind: "MENTOR",
        competitionId: competition.id,
        email: mentor.email,
        tokenHash: "hash-t093-mentor-a-" + mentor.id.slice(0, 8),
        invitedById: mentor.id,
        status: "ACCEPTED",
        acceptedById: mentor.id,
        acceptedAt: NOW,
        expiresAt: new Date(NOW.getTime() + 7 * 24 * HOUR_MS),
      },
    });

    const mentorAuth = await makeAuth(mentor);
    const otherAuth = await makeAuth(otherMentor);

    // 1. Non-mentor receives 403 FORBIDDEN on create (never leaks competition existence)
    const forbiddenCreate = await createSlotRoute(
      makeRequest("http://localhost/api/v1/mentor/slots", "POST", otherAuth, {
        competitionId: competition.id,
        startsAt: new Date(NOW.getTime() + 2 * HOUR_MS).toISOString(),
        endsAt: new Date(NOW.getTime() + 3 * HOUR_MS).toISOString(),
      }),
      { params: Promise.resolve({}) },
    );
    expect(forbiddenCreate.status).toBe(403);

    // 2. Mentor creates an unbooked slot -> 201
    const createRes = await createSlotRoute(
      makeRequest("http://localhost/api/v1/mentor/slots", "POST", mentorAuth, {
        competitionId: competition.id,
        roundId: round.id,
        startsAt: new Date(NOW.getTime() + 2 * HOUR_MS).toISOString(),
        endsAt: new Date(NOW.getTime() + 3 * HOUR_MS).toISOString(),
        location: "Phòng B203",
      }),
      { params: Promise.resolve({}) },
    );
    expect(createRes.status).toBe(201);
    const createdSlot = (await createRes.json()) as { id: string; location: string | null };
    expect(createdSlot.location).toBe("Phòng B203");

    // 3. Another mentor accessing Mentor A's slot receives 404 NOT_FOUND (no IDOR leak)
    const idorPatch = await updateSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${createdSlot.id}`, "PATCH", otherAuth, {
        location: "Hack",
      }),
      { params: Promise.resolve({ slotId: createdSlot.id }) },
    );
    expect(idorPatch.status).toBe(404);

    const idorDelete = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${createdSlot.id}`, "DELETE", otherAuth),
      { params: Promise.resolve({ slotId: createdSlot.id }) },
    );
    expect(idorDelete.status).toBe(404);

    // 4. Mentor updates unbooked slot -> 200
    const patchRes = await updateSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${createdSlot.id}`, "PATCH", mentorAuth, {
        location: "https://meet.google.com/ud-nexus-slot",
      }),
      { params: Promise.resolve({ slotId: createdSlot.id }) },
    );
    expect(patchRes.status).toBe(200);
    const patchedSlot = (await patchRes.json()) as { location: string | null };
    expect(patchedSlot.location).toBe("https://meet.google.com/ud-nexus-slot");

    // 5. Delete unbooked slot -> 204 with action=deleted
    const delUnbookedRes = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${createdSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: createdSlot.id }) },
    );
    expect(delUnbookedRes.status).toBe(204);
    expect(delUnbookedRes.headers.get("x-mentor-slot-action")).toBe("deleted");

    // 6. Create another slot and add a BOOKED booking
    const bookedSlotRes = await createSlotRoute(
      makeRequest("http://localhost/api/v1/mentor/slots", "POST", mentorAuth, {
        competitionId: competition.id,
        roundId: round.id,
        startsAt: new Date(NOW.getTime() + 4 * HOUR_MS).toISOString(),
        endsAt: new Date(NOW.getTime() + 5 * HOUR_MS).toISOString(),
        location: "Online Meet",
      }),
      { params: Promise.resolve({}) },
    );
    expect(bookedSlotRes.status).toBe(201);
    const bookedSlot = (await bookedSlotRes.json()) as { id: string };

    const booking = await prisma.mentorBooking.create({
      data: {
        slotId: bookedSlot.id,
        teamId: team.id,
        roundId: round.id,
        status: "BOOKED",
        bookedById: student.id,
        createdAt: NOW,
      },
    });

    // 7. IDOR on booking draft & feedback MUST return 404
    const idorDraft = await getDraftRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings/${booking.id}/submission-draft`,
        "GET",
        otherAuth,
      ),
      { params: Promise.resolve({ bookingId: booking.id }) },
    );
    expect(idorDraft.status).toBe(404);

    const idorFeedback = await createFeedbackRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings/${booking.id}/feedback`,
        "POST",
        otherAuth,
        { content: "Không được phép" },
      ),
      { params: Promise.resolve({ bookingId: booking.id }) },
    );
    expect(idorFeedback.status).toBe(404);

    // 8. DELETE and PATCH on booked slot MUST return 409 SLOT_HAS_BOOKING
    const delBookedRes = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${bookedSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: bookedSlot.id }) },
    );
    expect(delBookedRes.status).toBe(409);
    expect(((await delBookedRes.json()) as { errorCode: string }).errorCode).toBe(
      "SLOT_HAS_BOOKING",
    );

    const patchBookedRes = await updateSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${bookedSlot.id}`, "PATCH", mentorAuth, {
        location: "Phòng khác",
      }),
      { params: Promise.resolve({ slotId: bookedSlot.id }) },
    );
    expect(patchBookedRes.status).toBe(409);
    expect(((await patchBookedRes.json()) as { errorCode: string }).errorCode).toBe(
      "SLOT_HAS_BOOKING",
    );

    // 9. Slot with ONLY CANCELLED booking -> DELETE sets isCancelled=true (idempotent on repeat)
    const cancelledSlotRes = await createSlotRoute(
      makeRequest("http://localhost/api/v1/mentor/slots", "POST", mentorAuth, {
        competitionId: competition.id,
        startsAt: new Date(NOW.getTime() + 6 * HOUR_MS).toISOString(),
        endsAt: new Date(NOW.getTime() + 7 * HOUR_MS).toISOString(),
      }),
      { params: Promise.resolve({}) },
    );
    const cancelledSlot = (await cancelledSlotRes.json()) as { id: string };
    await prisma.mentorBooking.create({
      data: {
        slotId: cancelledSlot.id,
        teamId: team.id,
        roundId: round.id,
        status: "CANCELLED",
        bookedById: student.id,
        createdAt: NOW,
      },
    });

    const delCancelledRes = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${cancelledSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: cancelledSlot.id }) },
    );
    expect(delCancelledRes.status).toBe(204);
    expect(delCancelledRes.headers.get("x-mentor-slot-action")).toBe("cancelled");
    expect(
      (await prisma.mentorSlot.findUniqueOrThrow({ where: { id: cancelledSlot.id } })).isCancelled,
    ).toBe(true);

    // Repeat DELETE on already cancelled slot does not append a duplicate audit log
    const auditCountBefore = await prisma.auditLog.count({
      where: { targetId: cancelledSlot.id, action: "MENTOR_SLOT_CANCELLED" },
    });
    const delCancelledRepeat = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${cancelledSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: cancelledSlot.id }) },
    );
    expect(delCancelledRepeat.status).toBe(204);
    const auditCountAfter = await prisma.auditLog.count({
      where: { targetId: cancelledSlot.id, action: "MENTOR_SLOT_CANCELLED" },
    });
    expect(auditCountAfter).toBe(auditCountBefore);

    // 10. List slots returns hasBooking=true for booked slot
    const listSlotsRes = await listSlotsRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/slots?competitionId=${competition.id}`,
        "GET",
        mentorAuth,
      ),
      { params: Promise.resolve({}) },
    );
    expect(listSlotsRes.status).toBe(200);
    const slots = (await listSlotsRes.json()) as { id: string; hasBooking: boolean }[];
    expect(slots.find((s) => s.id === bookedSlot.id)?.hasBooking).toBe(true);

    // 11. Submission draft (API-116) uses real buildDraftVersionContent + submission_links
    const submission = await prisma.submission.create({
      data: {
        teamId: team.id,
        roundId: round.id,
        status: "DRAFT",
        currentVersionNo: 1,
      },
    });
    await prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 1,
        source: "MANUAL",
        createdById: student.id,
        content: buildDraftVersionContent(
          {
            solutionTitle: "Hệ thống dự báo giao thông",
            summary: "Bản nháp v1 chính thức",
          },
          [{ fieldKey: "pitchDeckUrl", url: "https://example.com/pitch-deck" }],
        ),
      },
    });
    await prisma.submissionLink.create({
      data: {
        submissionId: submission.id,
        fieldKey: "pitchDeckUrl",
        url: "https://example.com/pitch-deck",
        host: "example.com",
        checkStatus: "PUBLIC_OK",
      },
    });
    // Newer LOCAL_RECOVERY version must NOT override currentVersionNo=1
    await prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 2,
        source: "LOCAL_RECOVERY",
        createdById: student.id,
        content: buildDraftVersionContent({ solutionTitle: "Bản khôi phục chưa lưu" }, []),
      },
    });

    const draftRes = await getDraftRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings/${booking.id}/submission-draft`,
        "GET",
        mentorAuth,
      ),
      { params: Promise.resolve({ bookingId: booking.id }) },
    );
    expect(draftRes.status).toBe(200);
    const draftBody = (await draftRes.json()) as {
      submission: {
        fields: Record<string, string>;
        links: { fieldKey: string; url: string; checkStatus: string | null }[];
      };
    };
    expect(draftBody.submission.fields.solutionTitle).toBe("Hệ thống dự báo giao thông");
    expect(draftBody.submission.links).toEqual([
      {
        fieldKey: "pitchDeckUrl",
        url: "https://example.com/pitch-deck",
        checkStatus: "PUBLIC_OK",
      },
    ]);

    // 12. Post feedback (API-117) -> 201, booking status becomes DONE
    const feedbackRes = await createFeedbackRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings/${booking.id}/feedback`,
        "POST",
        mentorAuth,
        { content: "Bổ sung phần đánh giá độ chính xác mô hình." },
      ),
      { params: Promise.resolve({ bookingId: booking.id }) },
    );
    expect(feedbackRes.status).toBe(201);
    const feedbackBody = (await feedbackRes.json()) as {
      bookingStatus: string;
      teamId: string;
      mentorId: string;
    };
    expect(feedbackBody.bookingStatus).toBe("DONE");
    expect(feedbackBody.teamId).toBe(team.id);
    expect(feedbackBody.mentorId).toBe(mentor.id);

    // 13. Duplicate feedback -> 409 CONFLICT
    const dupFeedbackRes = await createFeedbackRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings/${booking.id}/feedback`,
        "POST",
        mentorAuth,
        { content: "Ghi đè lần 2" },
      ),
      { params: Promise.resolve({ bookingId: booking.id }) },
    );
    expect(dupFeedbackRes.status).toBe(409);

    // 14. List bookings shows DONE booking with feedback attached
    const listBookingsRes = await listBookingsRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings?competitionId=${competition.id}&status=DONE`,
        "GET",
        mentorAuth,
      ),
      { params: Promise.resolve({}) },
    );
    expect(listBookingsRes.status).toBe(200);
    const doneBookings = (await listBookingsRes.json()) as {
      bookingId: string;
      feedback: { content: string } | null;
    }[];
    expect(doneBookings).toHaveLength(1);
    expect(doneBookings[0]?.feedback?.content).toBe("Bổ sung phần đánh giá độ chính xác mô hình.");

    // 15. QT9 COI check: mentoring history retains mentor <-> team relationship
    const history = await getJudgeMentorHistoryStatuses(prisma, {
      competitionId: competition.id,
      judgeId: mentor.id,
      teamId: team.id,
    });
    expect(history).toContain("DONE");

    // 16. Revoked mentor (API-168) is blocked on POST/PATCH/DELETE slot, GET unfiltered slots, and POST feedback
    await prisma.invitation.update({
      where: { id: invitation.id },
      data: { status: "REVOKED", revokedAt: NOW, revokedById: mentor.id },
    });

    const revokedUnfiltered = await listSlotsRoute(
      makeRequest("http://localhost/api/v1/mentor/slots", "GET", mentorAuth),
      { params: Promise.resolve({}) },
    );
    expect(revokedUnfiltered.status).toBe(200);
    expect((await revokedUnfiltered.json()) as unknown[]).toEqual([]);

    const revokedCreate = await createSlotRoute(
      makeRequest("http://localhost/api/v1/mentor/slots", "POST", mentorAuth, {
        competitionId: competition.id,
        startsAt: new Date(NOW.getTime() + 8 * HOUR_MS).toISOString(),
        endsAt: new Date(NOW.getTime() + 9 * HOUR_MS).toISOString(),
      }),
      { params: Promise.resolve({}) },
    );
    expect(revokedCreate.status).toBe(403);

    const revokedPatch = await updateSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${bookedSlot.id}`, "PATCH", mentorAuth, {
        location: "Sau khi rút",
      }),
      { params: Promise.resolve({ slotId: bookedSlot.id }) },
    );
    expect(revokedPatch.status).toBe(403);

    const revokedDelete = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${bookedSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: bookedSlot.id }) },
    );
    expect(revokedDelete.status).toBe(403);

    const revokedFeedback = await createFeedbackRoute(
      makeRequest(
        `http://localhost/api/v1/mentor/bookings/${booking.id}/feedback`,
        "POST",
        mentorAuth,
        { content: "Sau khi bị rút" },
      ),
      { params: Promise.resolve({ bookingId: booking.id }) },
    );
    expect(revokedFeedback.status).toBe(403);
  });
});

describe("khung giờ chồng nhau của một Cố vấn", () => {
  const hoursLater = (hours: number) => new Date(NOW.getTime() + hours * HOUR_MS).toISOString();

  async function makeMentor(competitionCount: number) {
    const f = createTestFactories(prisma);
    const mentor = await f.user({ systemRole: "STAFF" });
    const owner = await f.user({ systemRole: "STAFF" });
    const unit = await f.organizerUnit({ contactUserId: owner.id });
    const competitionIds: string[] = [];
    for (let i = 0; i < competitionCount; i += 1) {
      const { id } = await f.competition({
        organizerUnitId: unit.id,
        createdById: owner.id,
        status: "PUBLISHED",
      });
      await prisma.invitation.create({
        data: {
          kind: "MENTOR",
          competitionId: id,
          email: mentor.email,
          tokenHash: `hash-overlap-${id}`,
          invitedById: owner.id,
          status: "ACCEPTED",
          acceptedById: mentor.id,
          acceptedAt: NOW,
          expiresAt: new Date(NOW.getTime() + 7 * 24 * HOUR_MS),
        },
      });
      competitionIds.push(id);
    }
    const auth = await makeAuth(mentor);
    const create = (competitionId: string, from: number, to: number) =>
      createSlotRoute(
        makeRequest("http://localhost/api/v1/mentor/slots", "POST", auth, {
          competitionId,
          startsAt: hoursLater(from),
          endsAt: hoursLater(to),
        }),
      );
    const update = (slotId: string, body: unknown) =>
      updateSlotRoute(
        makeRequest(`http://localhost/api/v1/mentor/slots/${slotId}`, "PATCH", auth, body),
        { params: Promise.resolve({ slotId }) },
      );
    return { mentor, competitionIds, create, update };
  }

  it("chặn tạo khung chồng giờ, kể cả ở cuộc thi khác; khung nối tiếp thì được", async () => {
    const { mentor, competitionIds, create } = await makeMentor(2);
    const [first, second] = competitionIds as [string, string];
    expect((await create(first, 10, 12)).status).toBe(201);

    for (const competitionId of [first, second]) {
      const res = await create(competitionId, 11, 13);
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        errorCode: "CONFLICT",
        message: "Bạn đã có khung giờ cố vấn khác trùng giờ này.",
        hint: expect.stringContaining("03:00 ngày 23/12/2026") as unknown,
      });
    }

    expect((await create(second, 12, 13)).status).toBe(201);
    expect(await prisma.mentorSlot.count({ where: { mentorId: mentor.id } })).toBe(2);
  });

  it("hai Cố vấn khác nhau vẫn mở được cùng giờ", async () => {
    const [a, b] = [await makeMentor(1), await makeMentor(1)];
    expect((await a.create(a.competitionIds[0]!, 10, 12)).status).toBe(201);
    expect((await b.create(b.competitionIds[0]!, 10, 12)).status).toBe(201);
  });

  it("gửi đồng thời ở hai cuộc thi chỉ tạo được một khung", async () => {
    const { competitionIds, create } = await makeMentor(2);
    const statuses = await Promise.all(
      competitionIds.map(async (id) => (await create(id, 10, 12)).status),
    );
    expect(statuses.sort()).toEqual([201, 409]);
  });

  it("chặn dời sang giờ của khung khác, không tính chính nó và khung đã hủy", async () => {
    const { competitionIds, create, update } = await makeMentor(1);
    const id = competitionIds[0]!;
    const { id: firstId } = (await (await create(id, 10, 12)).json()) as { id: string };
    const { id: secondId } = (await (await create(id, 14, 16)).json()) as { id: string };

    expect((await update(secondId, { startsAt: hoursLater(11) })).status).toBe(409);
    expect((await update(secondId, { startsAt: hoursLater(15) })).status).toBe(200);

    await prisma.mentorSlot.update({ where: { id: firstId }, data: { isCancelled: true } });
    expect((await update(secondId, { startsAt: hoursLater(11) })).status).toBe(200);
  });

  it("khung cũ đã chồng giờ từ trước vẫn đổi được địa điểm", async () => {
    const { mentor, competitionIds, create, update } = await makeMentor(1);
    const id = competitionIds[0]!;
    const { id: slotId } = (await (await create(id, 10, 12)).json()) as { id: string };
    await prisma.mentorSlot.create({
      data: {
        competitionId: id,
        mentorId: mentor.id,
        startsAt: new Date(hoursLater(11)),
        endsAt: new Date(hoursLater(13)),
      },
    });

    expect((await update(slotId, { location: "Phòng A101" })).status).toBe(200);
    // Giao diện luôn gửi kèm giờ hiện tại.
    const sameTime = { startsAt: hoursLater(10), endsAt: hoursLater(12), location: "Phòng B" };
    expect((await update(slotId, sameTime)).status).toBe(200);
  });
});
