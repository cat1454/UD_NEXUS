import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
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
  it("supports full slot lifecycle, blocks delete/edit when booked (409 SLOT_HAS_BOOKING), preserves cancelled history, serves read-only draft, and records feedback + QT9 COI history", async () => {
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

    // Give mentor accepted MENTOR invitation (D21)
    await prisma.invitation.create({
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

    // 1. Non-mentor receives 403 FORBIDDEN on create & list with competitionId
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

    // 3. Mentor updates unbooked slot -> 200
    const patchRes = await updateSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${createdSlot.id}`, "PATCH", mentorAuth, {
        location: "https://meet.google.com/ud-nexus-slot",
      }),
      { params: Promise.resolve({ slotId: createdSlot.id }) },
    );
    expect(patchRes.status).toBe(200);
    const patchedSlot = (await patchRes.json()) as { location: string | null };
    expect(patchedSlot.location).toBe("https://meet.google.com/ud-nexus-slot");

    // 4. Delete unbooked slot -> 204
    const delUnbookedRes = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${createdSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: createdSlot.id }) },
    );
    expect(delUnbookedRes.status).toBe(204);

    // 5. Create another slot and add a BOOKED booking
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

    // 6. DELETE and PATCH on booked slot MUST return 409 SLOT_HAS_BOOKING
    const delBookedRes = await deleteSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${bookedSlot.id}`, "DELETE", mentorAuth),
      { params: Promise.resolve({ slotId: bookedSlot.id }) },
    );
    expect(delBookedRes.status).toBe(409);
    const delBookedBody = (await delBookedRes.json()) as { errorCode: string };
    expect(delBookedBody.errorCode).toBe("SLOT_HAS_BOOKING");

    const patchBookedRes = await updateSlotRoute(
      makeRequest(`http://localhost/api/v1/mentor/slots/${bookedSlot.id}`, "PATCH", mentorAuth, {
        location: "Phòng khác",
      }),
      { params: Promise.resolve({ slotId: bookedSlot.id }) },
    );
    expect(patchBookedRes.status).toBe(409);
    const patchBookedBody = (await patchBookedRes.json()) as { errorCode: string };
    expect(patchBookedBody.errorCode).toBe("SLOT_HAS_BOOKING");

    // 7. Create a slot with ONLY a CANCELLED booking -> DELETE sets isCancelled = true and returns 204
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
    const reloadedCancelled = await prisma.mentorSlot.findUniqueOrThrow({
      where: { id: cancelledSlot.id },
    });
    expect(reloadedCancelled.isCancelled).toBe(true);

    // 8. List slots returns hasBooking=true for booked slot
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

    // 9. Submission draft (API-116) returns latest version read-only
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
        content: { projectTitle: "Hệ thống dự báo giao thông", summary: "Bản nháp v1" },
      },
    });
    // Newer LOCAL_RECOVERY version does not advance currentVersionNo: API-116 must still return v1
    await prisma.submissionVersion.create({
      data: {
        submissionId: submission.id,
        versionNo: 2,
        source: "LOCAL_RECOVERY",
        createdById: student.id,
        content: { projectTitle: "Bản khôi phục chưa lưu", summary: "Không được lộ" },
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
      submission: { content: { projectTitle: string } };
    };
    expect(draftBody.submission.content.projectTitle).toBe("Hệ thống dự báo giao thông");

    // 10. Post feedback (API-117) -> 201, booking status becomes DONE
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

    // 11. Duplicate feedback -> 409 CONFLICT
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

    // 12. List bookings shows DONE booking with feedback attached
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

    // 13. QT9 COI check: mentoring history retains mentor <-> team relationship
    const history = await getJudgeMentorHistoryStatuses(prisma, {
      competitionId: competition.id,
      judgeId: mentor.id,
      teamId: team.id,
    });
    expect(history).toContain("DONE");
  });
});
