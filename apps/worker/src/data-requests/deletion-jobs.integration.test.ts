// T-046: ẩn danh hóa tài khoản theo yêu cầu xóa, trên PostgreSQL thật trong schema tạm.
import { DATA_DELETE_REQUESTED } from "@ud-nexus/core";
import { REDACTED_CONTENT, enqueueEvent } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { outboxPoll } from "../outbox/poll";
import { createAccountDeletionJobs } from "./deletion-jobs";
import { seedActivity } from "./test-activity";

const START = new Date("2026-12-22T03:00:00Z");
const DAY = 24 * 3_600_000;
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };

let db: IsolatedTestDatabase;
let factories: TestFactories;
const deletions = createAccountDeletionJobs({
  prisma: () => db.prisma,
  logger,
  now: () => START,
});

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t046_worker");
});
beforeEach(async () => {
  await db.reset();
  factories = createTestFactories(db.prisma);
});
afterAll(async () => {
  await db?.drop();
});

async function requestDeletion(userId: string): Promise<string> {
  const { id } = await db.prisma.dataRequest.create({ data: { userId, kind: "DELETE" } });
  await enqueueEvent(db.prisma, {
    aggregateType: "data_request",
    aggregateId: id,
    eventType: DATA_DELETE_REQUESTED,
    payload: {},
    availableAt: START,
    idempotencyKey: `data-request:${id}`,
  });
  return id;
}

async function deleteAccount(userId: string) {
  const id = await requestDeletion(userId);
  await outboxPoll(db.prisma, deletions.outboxHandlers, { logger, clock: () => START }).run();
  return db.prisma.dataRequest.findUniqueOrThrow({ where: { id } });
}

/** Mọi dòng của mọi bảng dưới dạng chữ, để không sót cột nào khi tìm dấu vết của một người. */
async function dumpTables(): Promise<Map<string, string[]>> {
  const tables = await db.prisma.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = ${db.schemaName} AND table_name <> '_prisma_migrations'
  `;
  const dump = new Map<string, string[]>();
  for (const { name } of tables) {
    const rows = await db.prisma.$queryRawUnsafe<{ row: string }[]>(
      `SELECT to_jsonb(t)::text AS row FROM "${db.schemaName}"."${name}" AS t`,
    );
    dump.set(
      name,
      rows.map((r) => r.row),
    );
  }
  return dump;
}

const rowCounts = (dump: Map<string, string[]>) =>
  Object.fromEntries([...dump].map(([name, rows]) => [name, rows.length]));

describe("ẩn danh hóa", () => {
  it("không còn dấu vết ở bảng nào ngoài bài nộp của đội; không mất dòng, dữ liệu người khác giữ nguyên", async () => {
    const { me, peer, room } = await seedActivity(db.prisma, factories, START);
    await db.prisma.user.update({
      where: { id: me.id },
      data: { schoolEmail: "me@school.example.com", studentCode: "me-123456" },
    });
    await factories.authSession({ userId: me.id, userAgent: "me-browser" });
    await db.prisma.pushSubscription.createMany({
      data: [me, peer].map(({ id }) => {
        const owner = id === me.id ? "me" : "peer";
        return {
          userId: id,
          endpoint: `https://web.push.apple.com/${owner}-device`,
          p256dh: `${owner}-p256dh`,
          authSecret: `${owner}-auth`,
          userAgent: `${owner}-browser`,
        };
      }),
    });
    await db.prisma.pblProject.create({
      data: { userId: me.id, title: "me-project", summary: "me-summary", isPublic: true },
    });
    await db.prisma.takeawayCard.updateMany({
      where: { roomId: room.id },
      data: {
        pinnedPoints: [
          { alias: "me-alias", body: "me-room-live" },
          { alias: "peer-alias", body: "peer-room-live" },
          { alias: null, body: "system" },
        ],
      },
    });
    const before = await dumpTables();

    expect((await deleteAccount(me.id)).status).toBe("DONE");

    const after = await dumpTables();
    const traces = [...after]
      .filter(([, rows]) => rows.some((row) => /me[-@ ](?!alias)/.test(row)))
      .map(([name]) => name);
    expect(traces).toEqual(["submission_versions"]);
    expect(rowCounts(after)).toEqual({
      ...rowCounts(before),
      data_requests: 1,
      outbox_events: 1,
      // Thiết bị nhận Web Push của người bị xóa phải mất hẳn; của người khác giữ nguyên.
      push_subscriptions: 1,
    });
    const peerRows = (dump: Map<string, string[]>) =>
      [...dump]
        .filter(([name]) => name !== "takeaway_cards")
        .flatMap(([, rows]) => rows.filter((row) => /peer[-@ ]/.test(row)))
        .sort();
    expect(peerRows(after)).toEqual(peerRows(before));

    const cards = await db.prisma.takeawayCard.findMany({ where: { userId: peer.id } });
    expect(cards).toMatchObject([
      {
        ownStatement: "peer-card",
        pinnedPoints: [
          { alias: "me-alias", body: REDACTED_CONTENT },
          { alias: "peer-alias", body: "peer-room-live" },
          { alias: null, body: "system" },
        ],
      },
    ]);
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: me.id } })).toMatchObject({
      email: `deleted+${me.id}@anonymized.local`,
      fullName: "Người dùng đã xóa",
      providerSubject: `deleted:${me.id}`,
      schoolEmail: null,
      studentCode: null,
      bio: null,
      anonymizedAt: START,
    });
    expect(await db.prisma.authSession.count({ where: { userId: me.id, revokedAt: null } })).toBe(
      0,
    );
  });

  it("rút đơn vào đội đang chờ và xóa lời nhắn, giữ kết quả của đơn đã có (T-424)", async () => {
    const { peer, team } = await seedActivity(db.prisma, factories, START);
    const applicant = await factories.user();
    const post = await db.prisma.teamRecruitment.create({
      data: {
        teamId: team.id,
        createdById: peer.id,
        description: "Cần thêm người.",
        neededAxis: "TECH_DATA",
        slots: 1,
        applyDeadline: START,
      },
    });
    const base = { recruitmentId: post.id, teamId: team.id, applicantId: applicant.id };
    await db.prisma.teamApplication.createMany({
      data: [
        { ...base, message: "Đơn cũ", status: "REJECTED", decidedAt: START },
        { ...base, message: "Đơn đang chờ" },
      ],
    });

    await deleteAccount(applicant.id);

    const rows = await db.prisma.teamApplication.findMany({ orderBy: { status: "asc" } });
    expect(rows.map(({ status, message }) => ({ status, message }))).toEqual([
      { status: "REJECTED", message: null },
      { status: "WITHDRAWN", message: null },
    ]);
  });

  it("rút đơn và xóa lời nhắn ứng tuyển đề tài gợi ý; đóng đề tài mình đăng (ADR-58)", async () => {
    const [me, other] = [await factories.user(), await factories.user()];
    const topic = (advisorId: string) =>
      db.prisma.researchTopic.create({ data: { advisorId, title: "Đề tài", summary: "Tóm tắt" } });
    const [theirs, mine] = [await topic(other.id), await topic(me.id)];
    await db.prisma.researchTopicApplication.createMany({
      data: [
        { topicId: theirs.id, applicantId: me.id, message: "Lời nhắn của tôi" },
        { topicId: mine.id, applicantId: other.id, message: "Lời nhắn của bạn" },
      ],
    });

    await deleteAccount(me.id);

    const rows = await db.prisma.researchTopicApplication.findMany();
    expect(rows.find((row) => row.applicantId === me.id)).toMatchObject({
      status: "WITHDRAWN",
      message: null,
    });
    expect(rows.find((row) => row.applicantId === other.id)).toMatchObject({
      status: "DECLINED",
      message: "Lời nhắn của bạn",
    });
    expect(await db.prisma.researchTopic.findUnique({ where: { id: mine.id } })).toMatchObject({
      status: "CLOSED",
    });
    expect(await db.prisma.researchTopic.findUnique({ where: { id: theirs.id } })).toMatchObject({
      status: "OPEN",
    });
  });

  it("bảng điểm còn nguyên nhưng không còn họ tên", async () => {
    const { me, peer, team, competition, firstSubmission } = await seedActivity(
      db.prisma,
      factories,
      START,
    );
    const judge = await factories.user({ fullName: "Giám khảo Một" });
    const assignment = await db.prisma.judgeAssignment.create({
      data: {
        competitionId: competition.id,
        roundId: firstSubmission.roundId,
        submissionId: firstSubmission.id,
        judgeId: judge.id,
        assignedById: peer.id,
        status: "LOCKED",
      },
    });
    await db.prisma.score.create({
      data: {
        assignmentId: assignment.id,
        submissionId: firstSubmission.id,
        status: "LOCKED",
        average: 8.5,
        lockedAt: START,
      },
    });
    const board = () =>
      db.prisma.submission.findUniqueOrThrow({
        where: { id: firstSubmission.id },
        select: {
          scores: { select: { average: true, assignment: { select: { judge: true } } } },
          team: { select: { name: true, members: { select: { userId: true, user: true } } } },
        },
      });

    await deleteAccount(me.id);
    await deleteAccount(judge.id);

    const result = await board();
    expect(result.scores.map((s) => Number(s.average))).toEqual([8.5]);
    expect(result.scores[0]?.assignment.judge.fullName).toBe("Người dùng đã xóa");
    expect(result.team.name).toBe(team.name);
    expect(result.team.members).toHaveLength(2);
    expect(result.team.members.find((m) => m.userId === me.id)?.user.fullName).toBe(
      "Người dùng đã xóa",
    );
  });

  it("nội dung còn báo cáo chưa kết luận được giữ, thay nốt sau khi kết luận", async () => {
    const { me, peer, post } = await seedActivity(db.prisma, factories, START);
    const report = await db.prisma.moderationReport.create({
      data: {
        reporterId: peer.id,
        targetType: "FEED_POST",
        targetId: post.id,
        targetUserId: me.id,
        reasonCode: "SPAM",
        evidenceSnapshot: {},
      },
    });
    await deleteAccount(me.id);
    const body = async () =>
      (await db.prisma.feedPost.findUniqueOrThrow({ where: { id: post.id } })).body;
    expect(await body()).toBe("me-post");
    expect(await db.prisma.feedComment.count({ where: { body: "me-comment" } })).toBe(0);
    expect((await deletions.sweep()).redacted).toBe(0);

    await db.prisma.moderationReport.update({
      where: { id: report.id },
      data: { status: "RESOLVED_DISMISSED", resolvedById: peer.id, resolvedAt: START },
    });
    expect((await deletions.sweep()).redacted).toBe(1);
    expect(await body()).toBe(REDACTED_CONTENT);
    expect((await deletions.sweep()).redacted).toBe(0);
  });

  it("tệp xuất cũ hết hạn ngay và yêu cầu trích xuất đang chờ bị đóng", async () => {
    const user = await factories.user();
    const done = await db.prisma.dataRequest.create({
      data: {
        userId: user.id,
        kind: "EXPORT",
        status: "DONE",
        exportFileKey: "data-exports/a.json",
        exportExpiresAt: new Date(START.getTime() + DAY),
      },
    });
    const pending = await db.prisma.dataRequest.create({
      data: { userId: user.id, kind: "EXPORT" },
    });
    await deleteAccount(user.id);
    const find = (id: string) => db.prisma.dataRequest.findUniqueOrThrow({ where: { id } });
    expect((await find(done.id)).exportExpiresAt).toEqual(START);
    expect((await find(pending.id)).status).toBe("REJECTED");
  });

  it("đăng ký lại được bằng đúng email và tài khoản Google cũ", async () => {
    const user = await factories.user({ email: "again@example.com", providerSubject: "sub-1" });
    await deleteAccount(user.id);
    await expect(
      factories.user({ email: "again@example.com", providerSubject: "sub-1" }),
    ).resolves.toBeTruthy();
  });
});

describe("từ chối khi còn trách nhiệm", () => {
  it("Trưởng nhóm của đội còn thành viên: từ chối và không đổi gì; công bố kết quả rồi thì xóa được", async () => {
    const { me, peer, team, competition } = await seedActivity(db.prisma, factories, START);
    await db.prisma.teamMember.updateMany({ where: { userId: me.id }, data: { leftAt: null } });
    const rejected = await deleteAccount(peer.id);
    expect(rejected.status).toBe("REJECTED");
    expect(rejected.rejectReason).toContain("Chuyển quyền Trưởng nhóm cho thành viên khác");
    expect(await db.prisma.user.findUniqueOrThrow({ where: { id: peer.id } })).toMatchObject({
      fullName: "peer Họ Tên",
      anonymizedAt: null,
    });
    expect(await db.prisma.feedComment.count({ where: { body: "peer-comment" } })).toBe(1);

    await db.prisma.competition.update({
      where: { id: competition.id },
      data: { status: "RESULTS_PUBLISHED" },
    });
    expect((await deleteAccount(peer.id)).status).toBe("DONE");
    expect(await db.prisma.teamMember.count({ where: { teamId: team.id } })).toBe(2);
  });

  it("Trưởng nhóm khi đội chỉ còn mình thì xóa được", async () => {
    const { peer } = await seedActivity(db.prisma, factories, START);
    expect((await deleteAccount(peer.id)).status).toBe("DONE");
  });

  it("chủ nhiệm đề tài NCKH chưa đóng thì từ chối kèm lý do", async () => {
    const [user, advisor] = [await factories.user(), await factories.user()];
    const university = await factories.university();
    const unit = await factories.organizerUnit({
      universityId: university.id,
      contactUserId: advisor.id,
    });
    await db.prisma.researchProject.create({
      data: {
        leadId: user.id,
        advisorId: advisor.id,
        unitId: unit.id,
        title: "Đề tài",
        summary: "Tóm tắt",
        question: "Câu hỏi",
        objective: "Mục tiêu",
        method: "Phương pháp",
        status: "AWAITING_ADVISOR",
      },
    });
    const rejected = await deleteAccount(user.id);
    expect(rejected).toMatchObject({ status: "REJECTED" });
    expect(rejected.rejectReason).toContain("chủ nhiệm");
    expect(rejected.rejectReason).toContain("Liên hệ Quản trị viên");
  });
});

it("sự kiện FAILED thì đóng yêu cầu, tài khoản không đổi", async () => {
  const user = await factories.user();
  const id = await requestDeletion(user.id);
  await db.prisma.outboxEvent.updateMany({ data: { status: "FAILED" } });
  expect((await deletions.sweep()).closed).toBe(1);
  expect((await db.prisma.dataRequest.findUniqueOrThrow({ where: { id } })).status).toBe(
    "REJECTED",
  );
  expect((await db.prisma.user.findUniqueOrThrow({ where: { id: user.id } })).anonymizedAt).toBe(
    null,
  );
});
