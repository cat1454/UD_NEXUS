// Test tích hợp đầu-cuối T-099 (N04, QT1, QT3, QT5, QT11):
// Từ phòng Phiên ghép đội (API-51/API-52) -> Không gian đội (API-22) -> Khởi tạo bản nháp đầu DROP_TAKEAWAY
// (API-167, API-28, API-29, API-32) -> Quyền riêng tư Thẻ tổng kết (API-11) trên PostgreSQL + Redis thật.
import {
  SUBMISSION_MAX_FIELD_VALUE_LENGTH,
  readRedisUrl,
  type DropRoomOutcomePayload,
} from "@ud-nexus/core";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import Redis from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { apiRoute } from "@/lib/api/route";
import { CSRF_HEADER, SESSION_COOKIE, createSession, deriveCsrfToken } from "@/lib/auth/session";
import { listTakeawayCardsEndpoint } from "@/lib/saved-connections/endpoints";
import {
  createListTakeawayCardsHandler,
  type SavedConnectionDeps,
} from "@/lib/saved-connections/handlers";
import {
  initRoundSubmissionEndpoint,
  listSubmissionVersionsEndpoint,
  openRoundSubmissionEndpoint,
  saveSubmissionDraftEndpoint,
} from "@/lib/submissions/endpoints";
import { createRedisSubmissionFieldLockStore } from "@/lib/submissions/field-locks";
import {
  createInitRoundSubmissionHandler,
  createListSubmissionVersionsHandler,
  createOpenRoundSubmissionHandler,
  createSaveSubmissionDraftHandler,
  type SubmissionDeps,
} from "@/lib/submissions/handlers";
import { getTeamSpaceEndpoint } from "@/lib/teams/endpoints";
import { createGetTeamSpaceHandler } from "@/lib/teams/handlers";

import { getDropRoomOutcomeEndpoint, submitDropChoiceEndpoint } from "./choice-endpoints";
import {
  createGetDropRoomOutcomeHandler,
  createSubmitDropChoiceHandler,
  type DropChoiceDeps,
} from "./choice-handlers";

const DISCUSSION_ENDS_AT = new Date("2026-12-20T13:08:00.000Z");
const CHOICE_ENDS_AT = new Date("2026-12-20T13:09:30.000Z");
const IN_WINDOW = new Date("2026-12-20T13:08:30.000Z");
const ORIGIN = "http://localhost:3000";
const PROMPT = "Thiết kế giải pháp giảm rác thải nhựa tại ký túc xá Đại học Đà Nẵng.";

let db: IsolatedTestDatabase;
let factories: TestFactories;
let redis: Redis;
let clock = IN_WINDOW;

const choiceDeps = (): DropChoiceDeps => ({
  prisma: () => db.prisma,
  now: () => clock,
  publishOutcome: () => Promise.resolve(),
});

const submissionDeps = (): SubmissionDeps => ({
  prisma: () => db.prisma,
  now: () => clock,
  fieldLockStore: () => createRedisSubmissionFieldLockStore(redis),
});

const savedDeps = (): SavedConnectionDeps => ({
  prisma: () => db.prisma,
  now: () => clock,
  redis: () => redis,
  publish: () => Promise.resolve(),
});

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t099_web");
  factories = createTestFactories(db.prisma);
  redis = new Redis(readRedisUrl(process.env), { maxRetriesPerRequest: 1 });
}, 120_000);

beforeEach(async () => {
  await db.reset();
  clock = IN_WINDOW;
});

afterAll(async () => {
  redis?.disconnect();
  await db?.drop();
});

async function createPerson(universityId?: string) {
  const university = universityId ? { id: universityId } : await factories.university();
  const user = await factories.user({ universityId: university.id });
  const session = await createSession(db.prisma, {
    userId: user.id,
    systemRole: user.systemRole,
    userAgent: "vitest-t099",
    now: IN_WINDOW,
  });
  return {
    user,
    universityId: university.id,
    cookie: `${SESSION_COOKIE}=${session.token}`,
    csrf: deriveCsrfToken(session.token),
  };
}
type Person = Awaited<ReturnType<typeof createPerson>>;

async function createCompetitionFixture(
  owner: Person,
  options: { roundStatus?: "OPEN" | "UPCOMING"; deadline?: Date } = {},
) {
  const unit = await db.prisma.organizerUnit.create({
    data: {
      universityId: owner.universityId,
      name: "CLB Đổi mới sáng tạo",
      unitType: "CLUB",
      contactUserId: owner.user.id,
      contactName: "Đại diện",
      contactEmail: "clb-t099@udn.vn",
      status: "APPROVED",
    },
  });
  const competition = await db.prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: `cuoc-thi-t099-${crypto.randomUUID().slice(0, 8)}`,
      title: "Khởi nghiệp Xanh T-099",
      template: "HACKATHON_48H",
      status: "PUBLISHED",
      registrationDeadline: new Date("2027-01-01T12:00:00Z"),
      minTeamSize: 2,
      maxTeamSize: 4,
      minUniversities: 2,
      createdById: owner.user.id,
    },
  });
  const round1 = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng Ý tưởng",
      status: options.roundStatus ?? "OPEN",
      opensAt: new Date("2026-12-01T00:00:00Z"),
      submissionDeadline: options.deadline ?? new Date("2027-01-15T12:00:00Z"),
    },
  });
  return { competition, round1 };
}

async function createOneOnOneRoom(
  a: Person,
  b: Person,
  competitionId: string,
  options: { withMessages?: boolean } = {},
) {
  const session = await db.prisma.dropSession.create({
    data: {
      competitionId,
      startsAt: new Date("2026-12-20T13:00:00Z"),
      status: "DISCUSSING",
      promptSnapshot: PROMPT,
    },
  });
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: DISCUSSION_ENDS_AT,
      choiceEndsAt: CHOICE_ENDS_AT,
    },
  });
  const regA = await db.prisma.dropRegistration.create({
    data: {
      sessionId: session.id,
      userId: a.user.id,
      kind: "INDIVIDUAL",
      universityId: a.universityId,
      statement: "Nhận định riêng tư của sinh viên A về mô hình thu gom nhựa thông minh.",
      primaryAxis: "TECH_DATA",
      filterStatus: "ACCEPTED",
      confirmedAt: IN_WINDOW,
    },
  });
  const regB = await db.prisma.dropRegistration.create({
    data: {
      sessionId: session.id,
      userId: b.user.id,
      kind: "INDIVIDUAL",
      universityId: b.universityId,
      statement: "Nhận định riêng tư của sinh viên B về truyền thông thay đổi hành vi.",
      primaryAxis: "BUSINESS_MODEL",
      filterStatus: "ACCEPTED",
      confirmedAt: IN_WINDOW,
    },
  });
  const partA = await db.prisma.dropParticipant.create({
    data: {
      sessionId: session.id,
      roomId: room.id,
      userId: a.user.id,
      registrationId: regA.id,
      side: "SOLO",
      alias: "Cú Công nghệ",
      isDecider: true,
    },
  });
  const partB = await db.prisma.dropParticipant.create({
    data: {
      sessionId: session.id,
      roomId: room.id,
      userId: b.user.id,
      registrationId: regB.id,
      side: "SOLO",
      alias: "Sáo Kinh doanh",
      isDecider: true,
    },
  });

  if (options.withMessages !== false) {
    const purgeAfter = new Date("2027-03-20T13:00:00Z");
    await db.prisma.dropMessage.createMany({
      data: [
        {
          roomId: room.id,
          participantId: partA.id,
          kind: "USER",
          body: "Đặt thùng thu gom có mã QR ở từng tầng ký túc xá",
          isPinned: true,
          isHidden: false,
          piiFlagged: false,
          purgeAfter,
        },
        {
          roomId: room.id,
          participantId: partB.id,
          kind: "USER",
          body: "Liên kết căng tin đổi điểm xanh lấy phiếu ăn",
          isPinned: true,
          isHidden: false,
          piiFlagged: false,
          purgeAfter,
        },
        {
          roomId: room.id,
          participantId: partA.id,
          kind: "USER",
          body: "Tin bị tạm ẩn do vi phạm không được lọt vào bản nháp",
          isPinned: true,
          isHidden: true,
          piiFlagged: false,
          purgeAfter,
        },
        {
          roomId: room.id,
          participantId: partB.id,
          kind: "USER",
          body: "Liên hệ 0905123456 có gắn cờ PII không được lọt vào bản nháp",
          isPinned: true,
          isHidden: false,
          piiFlagged: true,
          purgeAfter,
        },
        {
          roomId: room.id,
          participantId: partA.id,
          kind: "USER",
          body: "Tin thảo luận thường chưa ghim",
          isPinned: false,
          isHidden: false,
          piiFlagged: false,
          purgeAfter,
        },
      ],
    });
  }
  return { session, room, partA, partB };
}

async function putChoice(
  roomId: string,
  person: Person,
  choice: "REVEAL" | "SAVE_CONNECTION" | "END",
) {
  const route = apiRoute(submitDropChoiceEndpoint, createSubmitDropChoiceHandler(choiceDeps()));
  return route(
    new Request(`${ORIGIN}/api/v1/drop-rooms/${roomId}/choice`, {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        cookie: person.cookie,
        [CSRF_HEADER]: person.csrf,
      },
      body: JSON.stringify({ choice }),
    }),
    { params: Promise.resolve({ roomId }) },
  );
}

async function getOutcome(roomId: string, person: Person) {
  const route = apiRoute(getDropRoomOutcomeEndpoint, createGetDropRoomOutcomeHandler(choiceDeps()));
  const res = await route(
    new Request(`${ORIGIN}/api/v1/drop-rooms/${roomId}/outcome`, {
      headers: { cookie: person.cookie },
    }),
    { params: Promise.resolve({ roomId }) },
  );
  return { status: res.status, body: (await res.json()) as DropRoomOutcomePayload };
}

async function getTeamSpace(teamId: string, person: Person) {
  const route = apiRoute(
    getTeamSpaceEndpoint,
    createGetTeamSpaceHandler({ prisma: () => db.prisma, now: () => clock }),
  );
  const res = await route(
    new Request(`${ORIGIN}/api/v1/teams/${teamId}`, {
      headers: { cookie: person.cookie },
    }),
    { params: Promise.resolve({ teamId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function initSubmission(teamId: string, roundId: string, person: Person) {
  const route = apiRoute(
    initRoundSubmissionEndpoint,
    createInitRoundSubmissionHandler(submissionDeps()),
  );
  const res = await route(
    new Request(`${ORIGIN}/api/v1/teams/${teamId}/rounds/${roundId}/submission`, {
      method: "POST",
      headers: { origin: ORIGIN, cookie: person.cookie, [CSRF_HEADER]: person.csrf },
    }),
    { params: Promise.resolve({ teamId, roundId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function openSubmission(teamId: string, roundId: string, person: Person) {
  const route = apiRoute(
    openRoundSubmissionEndpoint,
    createOpenRoundSubmissionHandler(submissionDeps()),
  );
  const res = await route(
    new Request(`${ORIGIN}/api/v1/teams/${teamId}/rounds/${roundId}/submission`, {
      headers: { cookie: person.cookie },
    }),
    { params: Promise.resolve({ teamId, roundId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function saveDraft(
  submissionId: string,
  person: Person,
  body: { baseVersion: number; fields: Record<string, string> },
) {
  const route = apiRoute(
    saveSubmissionDraftEndpoint,
    createSaveSubmissionDraftHandler(submissionDeps()),
  );
  const res = await route(
    new Request(`${ORIGIN}/api/v1/submissions/${submissionId}/draft`, {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        cookie: person.cookie,
        [CSRF_HEADER]: person.csrf,
      },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ submissionId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function listVersions(submissionId: string, person: Person) {
  const route = apiRoute(
    listSubmissionVersionsEndpoint,
    createListSubmissionVersionsHandler(submissionDeps()),
  );
  const res = await route(
    new Request(`${ORIGIN}/api/v1/submissions/${submissionId}/versions`, {
      headers: { cookie: person.cookie },
    }),
    { params: Promise.resolve({ submissionId }) },
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function listTakeawayCards(person: Person) {
  const route = apiRoute(listTakeawayCardsEndpoint, createListTakeawayCardsHandler(savedDeps()));
  const res = await route(
    new Request(`${ORIGIN}/api/v1/me/takeaway-cards`, {
      headers: { cookie: person.cookie },
    }),
    { params: Promise.resolve({}) },
  );
  return { status: res.status, body: (await res.json()) as { data: Record<string, unknown>[] } };
}

function hasLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) return true;
      i += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

describe("T-099: Lập đội từ phòng vào Không gian đội & Thẻ tổng kết thành bản nháp đầu (DROP_TAKEAWAY)", () => {
  it("TEAM_FORMED -> truy cập API-22 hợp lệ, chặn người ngoài, khởi tạo bản nháp DROP_TAKEAWAY không trùng và không ghi đè chỉnh sửa", async () => {
    const a = await createPerson();
    const b = await createPerson();
    const outsider = await createPerson();
    const { competition, round1 } = await createCompetitionFixture(a);
    const { room } = await createOneOnOneRoom(a, b, competition.id);

    expect((await putChoice(room.id, a, "REVEAL")).status).toBe(200);
    expect((await putChoice(room.id, b, "REVEAL")).status).toBe(200);
    clock = CHOICE_ENDS_AT;

    const outcomeA = await getOutcome(room.id, a);
    expect(outcomeA.status).toBe(200);
    expect(outcomeA.body.outcome).toBe("TEAM_FORMED");
    const teamId = outcomeA.body.teamId;
    if (!teamId) throw new Error("Thiếu teamId");

    // Kiểm tra createdFromRoomId trên DB.
    const teamRow = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });
    expect(teamRow.source).toBe("DROP_SESSION");
    expect(teamRow.createdFromRoomId).toBe(room.id);
    expect(teamRow.status).toBe("ELIGIBLE");

    // Quyền truy cập Không gian đội (API-22): thành viên hợp lệ 200, người ngoài 404.
    const spaceA = await getTeamSpace(teamId, a);
    const spaceB = await getTeamSpace(teamId, b);
    const spaceOutsider = await getTeamSpace(teamId, outsider);
    expect(spaceA.status).toBe(200);
    expect(spaceA.body).toMatchObject({ teamId, source: "DROP_SESSION", status: "ELIGIBLE" });
    expect(spaceB.status).toBe(200);
    expect(spaceOutsider.status).toBe(404);
    expect((await initSubmission(teamId, round1.id, outsider)).status).toBe(404);

    // Chưa tạo Submission ngay lúc chốt phòng: API-28 trả 404 trước khi gọi API-167.
    expect((await openSubmission(teamId, round1.id, a)).status).toBe(404);

    // Hai thành viên gọi API-167 đồng thời: chỉ tạo 1 Submission và 1 phiên bản DROP_TAKEAWAY.
    const [initA, initB] = await Promise.all([
      initSubmission(teamId, round1.id, a),
      initSubmission(teamId, round1.id, b),
    ]);
    expect([initA.status, initB.status].sort()).toEqual([200, 201]);
    expect(initA.body.submissionId).toBe(initB.body.submissionId);
    const submissionId = initA.body.submissionId as string;
    expect(initA.body.currentVersion).toBe(1);
    expect(initB.body.currentVersion).toBe(1);

    const seededFields = initA.body.fields as Record<string, string>;
    expect(seededFields.problemStatement).toBe(PROMPT);
    expect(seededFields.proposedSolution).toContain("Đặt thùng thu gom có mã QR");
    expect(seededFields.proposedSolution).toContain("Liên kết căng tin đổi điểm xanh");
    // Không lọt tin bị ẩn, tin có PII, tin chưa ghim, bí danh hay nhận định riêng tư của thẻ (QT5, QT11).
    const serialized = JSON.stringify(seededFields);
    expect(serialized).not.toContain("Tin bị tạm ẩn");
    expect(serialized).not.toContain("0905123456");
    expect(serialized).not.toContain("Tin thảo luận thường");
    expect(serialized).not.toContain("Cú Công nghệ");
    expect(serialized).not.toContain("Sáo Kinh doanh");
    expect(serialized).not.toContain("Nhận định riêng tư của sinh viên");
    expect(serialized).not.toContain(a.user.email);
    expect(serialized).not.toContain(b.user.email);

    // API-32 ghi nhận đúng 1 phiên bản nguồn DROP_TAKEAWAY.
    const versionsBeforeEdit = await listVersions(submissionId, a);
    expect(versionsBeforeEdit.status).toBe(200);
    expect(versionsBeforeEdit.body.data).toEqual([
      expect.objectContaining({ version: 1, source: "DROP_TAKEAWAY" }),
    ]);

    // Người dùng chỉnh sửa bản nháp lên phiên bản 2; gọi lại API-167 không ghi đè chỉnh sửa.
    const edited = await saveDraft(submissionId, a, {
      baseVersion: 1,
      fields: {
        problemStatement: "Đề bài đã biên tập lại bởi đội",
        proposedSolution: "Giải pháp hoàn thiện v2",
      },
    });
    expect(edited).toEqual({ status: 200, body: { version: 2 } });

    const reinit = await initSubmission(teamId, round1.id, b);
    expect(reinit.status).toBe(200);
    expect(reinit.body.currentVersion).toBe(2);
    expect(reinit.body.fields).toEqual({
      problemStatement: "Đề bài đã biên tập lại bởi đội",
      proposedSolution: "Giải pháp hoàn thiện v2",
    });

    // Vòng 2 mở mới sau khi vòng 1 đã có hồ sơ: không nhân đôi DROP_TAKEAWAY sang vòng sau.
    const round2 = await db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq: 2,
        name: "Vòng Chung kết",
        status: "OPEN",
        opensAt: new Date("2026-12-01T00:00:00Z"),
        submissionDeadline: new Date("2027-02-01T12:00:00Z"),
      },
    });
    const blockedRound2 = await initSubmission(teamId, round2.id, a);
    expect(blockedRound2.status).toBe(409);
    expect(blockedRound2.body).toMatchObject({ errorCode: "CONFLICT" });
    expect(await db.prisma.submission.count({ where: { teamId, roundId: round2.id } })).toBe(0);

    await db.prisma.competitionResult.create({
      data: {
        competitionId: competition.id,
        roundId: round1.id,
        teamId,
        status: "PUBLISHED",
        outcome: "ADVANCED",
        publishedAt: clock,
      },
    });
    const initRound2 = await initSubmission(teamId, round2.id, a);
    expect(initRound2.status).toBe(201);
    expect(initRound2.body.currentVersion).toBe(0);
    expect(initRound2.body.fields).toEqual({});

    // Thẻ tổng kết vẫn riêng tư tuyệt đối theo QT11: mỗi người chỉ thấy thẻ của chính mình.
    const [cardsA, cardsB, cardsOutsider] = await Promise.all([
      listTakeawayCards(a),
      listTakeawayCards(b),
      listTakeawayCards(outsider),
    ]);
    expect(cardsA.body.data).toHaveLength(1);
    expect(cardsA.body.data[0]).toMatchObject({
      takeawayCardId: outcomeA.body.takeawayCardId,
      isPublic: false,
      ownStatement: expect.stringContaining("sinh viên A") as string,
    });
    expect(JSON.stringify(cardsA.body)).not.toContain("sinh viên B");
    expect(cardsB.body.data).toHaveLength(1);
    expect(JSON.stringify(cardsB.body)).not.toContain("sinh viên A");
    expect(cardsOutsider.body.data).toHaveLength(0);
  });

  it("không tạo hồ sơ trái điều kiện vòng thi (UPCOMING)", async () => {
    const a = await createPerson();
    const b = await createPerson();
    const { competition, round1 } = await createCompetitionFixture(a, {
      roundStatus: "UPCOMING",
    });
    const { room } = await createOneOnOneRoom(a, b, competition.id, { withMessages: true });

    await putChoice(room.id, a, "REVEAL");
    await putChoice(room.id, b, "REVEAL");
    clock = CHOICE_ENDS_AT;
    const outcome = await getOutcome(room.id, a);
    const teamId = outcome.body.teamId!;

    // Vòng UPCOMING -> từ chối ROUND_NOT_OPEN, không tạo Submission hay SubmissionVersion.
    const blocked = await initSubmission(teamId, round1.id, a);
    expect(blocked.status).toBe(409);
    expect(blocked.body.errorCode).toBe("ROUND_NOT_OPEN");
    expect(await db.prisma.submission.count({ where: { teamId } })).toBe(0);
    expect(await db.prisma.submissionVersion.count()).toBe(0);
  });

  describe("P1 hồi quy: tin đã ghim bị kiểm duyệt ẩn sau TEAM_FORMED không được xuất hiện lại ở API-167", () => {
    const MODERATED_TEXT = "Nội dung ghim hợp lệ lúc chốt phòng nhưng bị kiểm duyệt ẩn sau đó";
    const PURGE_AFTER = new Date("2027-01-01T00:00:00.000Z");
    const AFTER_PURGE_AT = new Date("2027-01-02T00:00:00.000Z");

    async function setupFormedTeamWithHiddenPinnedMessage() {
      const a = await createPerson();
      const b = await createPerson();
      const { competition, round1 } = await createCompetitionFixture(a);
      const { room, partA } = await createOneOnOneRoom(a, b, competition.id, {
        withMessages: false,
      });

      const pinnedMessage = await db.prisma.dropMessage.create({
        data: {
          roomId: room.id,
          participantId: partA.id,
          kind: "USER",
          body: MODERATED_TEXT,
          isPinned: true,
          isHidden: false,
          piiFlagged: false,
          purgeAfter: PURGE_AFTER,
        },
      });

      await putChoice(room.id, a, "REVEAL");
      await putChoice(room.id, b, "REVEAL");
      clock = CHOICE_ENDS_AT;
      const outcome = await getOutcome(room.id, a);
      expect(outcome.status).toBe(200);
      expect(outcome.body.outcome).toBe("TEAM_FORMED");
      const teamId = outcome.body.teamId!;

      // Xác nhận tại thời điểm TEAM_FORMED, projectSummary đã ghi nhận tin vừa ghim.
      const teamRow = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });
      expect(teamRow.projectSummary).toContain(MODERATED_TEXT);

      // Sau TEAM_FORMED, tin bị đánh dấu ẩn trước lần gọi API-167 đầu tiên.
      await db.prisma.dropMessage.update({
        where: { id: pinnedMessage.id },
        data: { isHidden: true },
      });

      return { a, b, competition, round1, room, teamId, pinnedMessage };
    }

    it("ca 1: tin bị ẩn còn trong DB -> chỉ seed đề bài, không lọt nội dung bị ẩn ở response và DB", async () => {
      const { a, round1, teamId } = await setupFormedTeamWithHiddenPinnedMessage();

      const res = await initSubmission(teamId, round1.id, a);
      expect(res.status).toBe(201);
      expect(res.body.currentVersion).toBe(1);
      expect(res.body.fields).toEqual({ problemStatement: PROMPT });
      expect(JSON.stringify(res.body)).not.toContain(MODERATED_TEXT);

      const submissionId = res.body.submissionId as string;
      const versions = await db.prisma.submissionVersion.findMany({ where: { submissionId } });
      expect(versions).toHaveLength(1);
      expect(versions[0]).toMatchObject({
        versionNo: 1,
        source: "DROP_TAKEAWAY",
        content: { fields: { problemStatement: PROMPT }, links: [] },
      });
      expect(JSON.stringify(versions[0]?.content)).not.toContain(MODERATED_TEXT);
    });

    it("ca 2: tin đã dọn theo purge_after (mô phỏng D15) nhưng còn phòng -> chỉ seed đề bài, không fallback projectSummary", async () => {
      const { a, round1, room, teamId } = await setupFormedTeamWithHiddenPinnedMessage();

      // Mô phỏng Worker D15 dọn tin đã quá hạn purge_after nhưng giữ metadata drop_rooms.
      const deleted = await db.prisma.dropMessage.deleteMany({
        where: { roomId: room.id, purgeAfter: { lte: AFTER_PURGE_AT } },
      });
      expect(deleted.count).toBe(1);
      expect(await db.prisma.dropMessage.count({ where: { roomId: room.id } })).toBe(0);

      const res = await initSubmission(teamId, round1.id, a);
      expect(res.status).toBe(201);
      expect(res.body.currentVersion).toBe(1);
      expect(res.body.fields).toEqual({ problemStatement: PROMPT });
      expect(JSON.stringify(res.body)).not.toContain(MODERATED_TEXT);

      const submissionId = res.body.submissionId as string;
      const versions = await db.prisma.submissionVersion.findMany({ where: { submissionId } });
      expect(versions).toHaveLength(1);
      expect(versions[0]).toMatchObject({
        versionNo: 1,
        source: "DROP_TAKEAWAY",
        content: { fields: { problemStatement: PROMPT }, links: [] },
      });
      expect(JSON.stringify(versions[0]?.content)).not.toContain(MODERATED_TEXT);
    });

    it("ca 3: tin đã dọn theo purge_after rồi phòng bị xóa (FK SET NULL) -> API-167 trả 201 bản nháp trống, không tạo DROP_TAKEAWAY", async () => {
      const { a, round1, room, teamId } = await setupFormedTeamWithHiddenPinnedMessage();

      await db.prisma.dropMessage.deleteMany({
        where: { roomId: room.id, purgeAfter: { lte: AFTER_PURGE_AT } },
      });
      await db.prisma.dropRoom.delete({ where: { id: room.id } });

      const teamAfterDelete = await db.prisma.team.findUniqueOrThrow({ where: { id: teamId } });
      expect(teamAfterDelete.createdFromRoomId).toBeNull();
      // API-22 vẫn hoạt động bình thường cho thành viên đội.
      expect((await getTeamSpace(teamId, a)).status).toBe(200);

      const res = await initSubmission(teamId, round1.id, a);
      expect(res.status).toBe(201);
      expect(res.body.currentVersion).toBe(0);
      expect(res.body.fields).toEqual({});
      expect(JSON.stringify(res.body)).not.toContain(MODERATED_TEXT);

      const submissionId = res.body.submissionId as string;
      expect(await db.prisma.submissionVersion.count({ where: { submissionId } })).toBe(0);
    });

    it("ca 4 (P3): phòng nguồn thiếu liên kết ngược createdTeamId = NULL -> API-167 trả 201 bản nháp trống, không tạo DROP_TAKEAWAY", async () => {
      const { a, round1, room, teamId } = await setupFormedTeamWithHiddenPinnedMessage();

      await db.prisma.dropRoom.update({
        where: { id: room.id },
        data: { createdTeamId: null },
      });

      const res = await initSubmission(teamId, round1.id, a);
      expect(res.status).toBe(201);
      expect(res.body.currentVersion).toBe(0);
      expect(res.body.fields).toEqual({});
      expect(JSON.stringify(res.body)).not.toContain(MODERATED_TEXT);

      const submissionId = res.body.submissionId as string;
      expect(await db.prisma.submissionVersion.count({ where: { submissionId } })).toBe(0);
    });
  });

  it("Unicode: emoji nằm ngang ranh giới 20.000 đơn vị UTF-16 lưu PostgreSQL JSONB thành công, API-167 trả 201 version 1 và đọc lại hợp lệ", async () => {
    const a = await createPerson();
    const b = await createPerson();
    const { competition, round1 } = await createCompetitionFixture(a);
    const { session, room, partA } = await createOneOnOneRoom(a, b, competition.id, {
      withMessages: false,
    });

    const longPrompt = `${"a".repeat(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1)}🚀phần-vượt-ngưỡng`;
    await db.prisma.dropSession.update({
      where: { id: session.id },
      data: { promptSnapshot: longPrompt },
    });

    // Chèn đủ tin ghim (mỗi tin <= 1000 ký tự theo CHECK drop_messages_body_length_check) để tổng
    // proposedSolution vượt 20.000 và có emoji nằm đúng ngang ranh giới UTF-16 20.000.
    const purgeAfter = new Date("2027-03-20T13:00:00Z");
    const bodies: string[] = [];
    let currentLen = "Ý đã ghim từ Phiên ghép đội:".length;
    for (let i = 1; i <= 25; i += 1) {
      const linePrefix = `\n${i}. `;
      const remaining = SUBMISSION_MAX_FIELD_VALUE_LENGTH - currentLen - linePrefix.length;
      if (remaining > 900) {
        const body = "b".repeat(900);
        bodies.push(body);
        currentLen += linePrefix.length + body.length;
      } else {
        // Đặt emoji (2 UTF-16 units) bắt đầu tại đúng vị trí 19.999 -> high surrogate ở 19.999, low ở 20.000.
        const pad = Math.max(0, remaining - 1);
        const body = `${"c".repeat(pad)}🚀du`;
        bodies.push(body);
        break;
      }
    }
    for (const body of bodies) {
      await db.prisma.dropMessage.create({
        data: {
          roomId: room.id,
          participantId: partA.id,
          kind: "USER",
          body,
          isPinned: true,
          isHidden: false,
          piiFlagged: false,
          purgeAfter,
        },
      });
    }

    await putChoice(room.id, a, "REVEAL");
    await putChoice(room.id, b, "REVEAL");
    clock = CHOICE_ENDS_AT;
    const outcome = await getOutcome(room.id, a);
    expect(outcome.status).toBe(200);
    const teamId = outcome.body.teamId!;

    const res = await initSubmission(teamId, round1.id, a);
    expect(res.status).toBe(201);
    expect(res.body.currentVersion).toBe(1);
    const submissionId = res.body.submissionId as string;

    const fields = res.body.fields as Record<string, string>;
    expect(fields.problemStatement?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1);
    expect(hasLoneSurrogate(fields.problemStatement ?? "")).toBe(false);
    expect(fields.proposedSolution?.length).toBe(SUBMISSION_MAX_FIELD_VALUE_LENGTH - 1);
    expect(hasLoneSurrogate(fields.proposedSolution ?? "")).toBe(false);

    // Đọc lại từ PostgreSQL qua cả DB lẫn API-28 để xác nhận chuỗi lưu và đọc lại hợp lệ hoàn toàn.
    const storedVersion = await db.prisma.submissionVersion.findUniqueOrThrow({
      where: { submissionId_versionNo: { submissionId, versionNo: 1 } },
    });
    expect(storedVersion.source).toBe("DROP_TAKEAWAY");
    const reopened = await openSubmission(teamId, round1.id, b);
    expect(reopened.status).toBe(200);
    expect(reopened.body.currentVersion).toBe(1);
    const reopenedFields = reopened.body.fields as Record<string, string>;
    expect(reopenedFields.problemStatement).toBe(fields.problemStatement);
    expect(reopenedFields.proposedSolution).toBe(fields.proposedSolution);
    expect(hasLoneSurrogate(reopenedFields.problemStatement ?? "")).toBe(false);
    expect(hasLoneSurrogate(reopenedFields.proposedSolution ?? "")).toBe(false);
  });

  it("CONNECTION_SAVED và ENDED không tạo đội, không lộ danh tính và không tạo bản nháp đội", async () => {
    const a = await createPerson();
    const b = await createPerson();
    const { competition } = await createCompetitionFixture(a);
    const { room } = await createOneOnOneRoom(a, b, competition.id);

    await putChoice(room.id, a, "REVEAL");
    await putChoice(room.id, b, "SAVE_CONNECTION");
    clock = CHOICE_ENDS_AT;

    const outcomeA = await getOutcome(room.id, a);
    expect(outcomeA.status).toBe(200);
    expect(outcomeA.body).toMatchObject({ outcome: "CONNECTION_SAVED", teamId: null });
    expect("revealedMembers" in outcomeA.body).toBe(false);
    expect(await db.prisma.team.count()).toBe(0);
    expect(await db.prisma.submission.count()).toBe(0);
  });

  it("TEAM_CANDIDATE -> CANDIDATE_JOINED mở quyền API-22 và API-28 cho ứng viên mà không ghi đè nguồn đội hay bản nháp đã soạn", async () => {
    const leader = await createPerson();
    const candidate = await createPerson();
    const outsider = await createPerson();
    const { competition, round1 } = await createCompetitionFixture(leader);

    const team = await db.prisma.team.create({
      data: {
        competitionId: competition.id,
        name: "Đội khởi tạo trực tiếp",
        source: "DIRECT",
        status: "RECRUITING",
        projectSummary: "Tóm tắt riêng của đội",
      },
    });
    await db.prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        userId: leader.user.id,
        universityId: leader.universityId,
        role: "LEADER",
      },
    });

    // Tin tuyển cần nhiều người hơn số chỗ sẽ còn lại sau khi ứng viên vào đội (T-423).
    await db.prisma.teamRecruitment.create({
      data: {
        teamId: team.id,
        createdById: leader.user.id,
        description: "Đội cần thêm người làm khảo sát.",
        neededAxis: "PEOPLE_EXPERIENCE",
        slots: competition.maxTeamSize - 1,
        applyDeadline: new Date("2026-12-31T00:00:00Z"),
      },
    });

    // Đội đã khởi tạo và chỉnh sửa hồ sơ trước khi mở phòng tuyển ứng viên.
    const initExisting = await initSubmission(team.id, round1.id, leader);
    expect(initExisting.status).toBe(201);
    const existingSubId = initExisting.body.submissionId as string;
    expect(
      (
        await saveDraft(existingSubId, leader, {
          baseVersion: 0,
          fields: { problemStatement: "Bản nháp đã soạn trước khi tuyển" },
        })
      ).status,
    ).toBe(200);

    const session = await db.prisma.dropSession.create({
      data: {
        competitionId: competition.id,
        startsAt: new Date("2026-12-20T13:00:00Z"),
        status: "DISCUSSING",
        promptSnapshot: PROMPT,
      },
    });
    const room = await db.prisma.dropRoom.create({
      data: {
        sessionId: session.id,
        kind: "TEAM_CANDIDATE",
        teamId: team.id,
        discussionEndsAt: DISCUSSION_ENDS_AT,
        choiceEndsAt: CHOICE_ENDS_AT,
      },
    });
    await db.prisma.dropParticipant.createMany({
      data: [
        {
          sessionId: session.id,
          roomId: room.id,
          userId: leader.user.id,
          side: "TEAM",
          alias: "Đội Alpha",
          isDecider: true,
        },
        {
          sessionId: session.id,
          roomId: room.id,
          userId: candidate.user.id,
          side: "CANDIDATE",
          alias: "Ứng viên Beta",
          isDecider: true,
        },
      ],
    });

    expect((await putChoice(room.id, leader, "REVEAL")).status).toBe(200);
    expect((await putChoice(room.id, candidate, "REVEAL")).status).toBe(200);
    clock = CHOICE_ENDS_AT;

    const outcome = await getOutcome(room.id, candidate);
    expect(outcome.status).toBe(200);
    expect(outcome.body).toMatchObject({ outcome: "CANDIDATE_JOINED", teamId: team.id });

    // Ứng viên mới truy cập được Không gian đội (API-22) và hồ sơ hiện có (API-28), người ngoài bị 404.
    const spaceCandidate = await getTeamSpace(team.id, candidate);
    expect(spaceCandidate.status).toBe(200);
    expect(spaceCandidate.body).toMatchObject({
      teamId: team.id,
      source: "DIRECT",
      status: "ELIGIBLE",
      projectSummary: "Tóm tắt riêng của đội",
    });
    expect((await getTeamSpace(team.id, outsider)).status).toBe(404);

    const subCandidate = await openSubmission(team.id, round1.id, candidate);
    expect(subCandidate.status).toBe(200);
    expect(subCandidate.body).toMatchObject({
      submissionId: existingSubId,
      currentVersion: 1,
      fields: { problemStatement: "Bản nháp đã soạn trước khi tuyển" },
    });

    const refreshedTeam = await db.prisma.team.findUniqueOrThrow({ where: { id: team.id } });
    expect(refreshedTeam.createdFromRoomId).toBeNull();
    expect(refreshedTeam.source).toBe("DIRECT");
    expect(await db.prisma.teamRecruitment.findFirstOrThrow()).toMatchObject({
      status: "OPEN",
      slots: competition.maxTeamSize - 2,
    });
  });
});
