// Dọn dữ liệu hằng đêm (T-086) trên PostgreSQL thật: đúng mốc 90 ngày ở cả ba bảng tin nhắn, giữ tin còn
// báo cáo đang mở, an toàn khi có người báo cáo đúng lúc đang dọn.
import {
  PURGEABLE_MESSAGE_KINDS,
  createDropMessageReport,
  type PrismaClient,
  type PurgeableMessageKind,
} from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories, type TestFactories } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { createRetentionJobs } from "./purge-jobs";

const DAY_MS = 86_400_000;
const NOW = new Date("2027-03-20T19:30:00Z");
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY_MS);

let db: TestDatabase;
let prisma: PrismaClient;
let f: TestFactories;
let author = "";
let reader = "";
let roomId = "";
let participantId = "";
let savedId = "";
let feedId = "";

beforeAll(async () => {
  db = await createTestDatabase("it_t086_retention");
  prisma = db.prisma;
  f = createTestFactories(prisma);
  author = (await f.user()).id;
  reader = (await f.user({ verificationStatus: "DOMAIN_VERIFIED" })).id;
  const session = await f.dropSession({ status: "DISCUSSING" });
  const room = await prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: daysAgo(91),
      choiceEndsAt: daysAgo(91),
    },
  });
  roomId = room.id;
  const join = (userId: string, alias: string, side: string) =>
    prisma.dropParticipant.create({
      data: { sessionId: session.id, roomId, userId, alias, side, isDecider: true },
    });
  participantId = (await join(author, "Mây Sáng", "SOLO")).id;
  await join(reader, "Gió Biển", "SOLO");
  savedId = (
    await prisma.savedConnection.create({
      data: { roomId, status: "EXPIRED", expiresAt: daysAgo(84) },
    })
  ).id;
  const post = await prisma.feedPost.create({ data: { authorId: author, body: "Ý tưởng" } });
  const comment = await prisma.feedComment.create({
    data: { postId: post.id, authorId: reader, directionTag: "RISK", body: "Góp ý" },
  });
  feedId = (
    await prisma.feedConnection.create({
      data: {
        postId: post.id,
        commentId: comment.id,
        posterId: author,
        commenterId: reader,
        requesterId: reader,
        status: "CLOSED",
        requestExpiresAt: daysAgo(91),
      },
    })
  ).id;
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

beforeEach(async () => {
  await prisma.moderationReport.deleteMany();
  await prisma.dropMessage.deleteMany();
  await prisma.savedConnectionMessage.deleteMany();
  await prisma.feedConnectionMessage.deleteMany();
  await prisma.authSession.deleteMany();
});

const times = (purgeAfter: Date) => ({
  createdAt: new Date(purgeAfter.getTime() - 90 * DAY_MS),
  purgeAfter,
});

const MESSAGES: Record<
  PurgeableMessageKind,
  { create: (purgeAfter: Date) => Promise<{ id: string }>; ids: () => Promise<string[]> }
> = {
  DROP_MESSAGE: {
    create: (at) =>
      prisma.dropMessage.create({
        data: { roomId, participantId, kind: "USER", body: "Tin phòng", ...times(at) },
      }),
    ids: async () => (await prisma.dropMessage.findMany()).map((row) => row.id),
  },
  SAVED_CONNECTION_MESSAGE: {
    create: (at) =>
      prisma.savedConnectionMessage.create({
        data: { connectionId: savedId, participantId, body: "Tin kênh 7 ngày", ...times(at) },
      }),
    ids: async () => (await prisma.savedConnectionMessage.findMany()).map((row) => row.id),
  },
  FEED_CONNECTION_MESSAGE: {
    create: (at) =>
      prisma.feedConnectionMessage.create({
        data: { connectionId: feedId, senderId: author, body: "Tin Bảng tin", ...times(at) },
      }),
    ids: async () => (await prisma.feedConnectionMessage.findMany()).map((row) => row.id),
  },
};

const report = (targetType: PurgeableMessageKind, targetId: string, status: string) =>
  prisma.moderationReport.create({
    data: {
      reporterId: reader,
      targetType,
      targetId,
      targetUserId: author,
      reasonCode: "SPAM",
      evidenceSnapshot: { body: "bản chụp" },
      status,
      resolvedAt: status.startsWith("RESOLVED") ? NOW : null,
    },
  });

const info = vi.fn();
const purge = (batchSize?: number) =>
  createRetentionJobs({
    prisma: () => prisma,
    logger: { info, error: vi.fn() },
    now: () => NOW,
    ...(batchSize === undefined ? {} : { batchSize }),
  }).purge();

describe.each(PURGEABLE_MESSAGE_KINDS)("%s", (kind) => {
  const { create, ids } = MESSAGES[kind];

  it("xóa tin đúng lúc tới hạn, giữ tin chưa tới hạn", async () => {
    await create(NOW);
    const fresh = await create(new Date(NOW.getTime() + 1));
    expect(await purge()).toBe(1);
    expect(await ids()).toEqual([fresh.id]);
    expect(await purge()).toBe(0);
  });

  it("giữ tin có báo cáo OPEN hoặc AUTO_HIDDEN, xóa khi mọi báo cáo đã kết luận", async () => {
    const open = await create(daysAgo(1));
    const hidden = await create(daysAgo(1));
    const resolved = await create(daysAgo(1));
    const openReport = await report(kind, open.id, "OPEN");
    await report(kind, hidden.id, "AUTO_HIDDEN");
    const kept = await report(kind, resolved.id, "RESOLVED_DISMISSED");

    expect(await purge()).toBe(1);
    expect((await ids()).sort()).toEqual([open.id, hidden.id].sort());
    // Báo cáo và bản chụp bằng chứng không bị dọn theo tin.
    expect(await prisma.moderationReport.findUnique({ where: { id: kept.id } })).toMatchObject({
      evidenceSnapshot: { body: "bản chụp" },
    });

    await prisma.moderationReport.update({
      where: { id: openReport.id },
      data: { status: "RESOLVED_VIOLATION", resolvedAt: NOW },
    });
    expect(await purge()).toBe(1);
    expect(await ids()).toEqual([hidden.id]);
  });
});

it("báo cáo của loại nội dung khác trùng id không giữ tin lại", async () => {
  const message = await MESSAGES.DROP_MESSAGE.create(daysAgo(1));
  await report("SAVED_CONNECTION_MESSAGE", message.id, "OPEN");
  expect(await purge()).toBe(1);
});

it("dọn hết khi nhiều hơn một lô, giữ metadata phòng và chỉ ghi số lượng vào log", async () => {
  for (let i = 0; i < 5; i += 1) await MESSAGES.DROP_MESSAGE.create(daysAgo(i + 1));
  info.mockClear();
  expect(await purge(2)).toBe(5);
  expect(await prisma.dropRoom.count({ where: { id: roomId } })).toBe(1);
  expect(info).toHaveBeenCalledTimes(1);
  expect(info.mock.calls[0]?.[0]).toContain('"DROP_MESSAGE":5');
  expect(info.mock.calls[0]?.[0]).not.toContain("Tin phòng");
});

it("báo cáo tạo song song với lượt dọn: có báo cáo thì tin còn, không thì báo cáo nhận NOT_FOUND", async () => {
  for (let round = 0; round < 15; round += 1) {
    const message = await MESSAGES.DROP_MESSAGE.create(daysAgo(1));
    const [created] = await Promise.all([
      createDropMessageReport(prisma, {
        reporterId: reader,
        targetId: message.id,
        reasonCode: "SPAM",
        detail: null,
      }),
      purge(),
    ]);
    const isKept = (await MESSAGES.DROP_MESSAGE.ids()).includes(message.id);
    expect(isKept).toBe(created.kind === "CREATED");
  }
});

it("tin đang bị khóa để báo cáo: bỏ qua không chờ, báo cáo commit xong thì giữ lại", async () => {
  const message = await MESSAGES.DROP_MESSAGE.create(daysAgo(1));
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM drop_messages WHERE id = ${message.id}::uuid FOR UPDATE`;
    expect(await purge()).toBe(0);
    await tx.moderationReport.create({
      data: {
        reporterId: reader,
        targetType: "DROP_MESSAGE",
        targetId: message.id,
        targetUserId: author,
        reasonCode: "SPAM",
        evidenceSnapshot: {},
      },
    });
  });
  expect(await purge()).toBe(0);
  expect(await MESSAGES.DROP_MESSAGE.ids()).toEqual([message.id]);
});

it("xóa phiên đăng nhập đã hết hạn, giữ phiên còn hạn", async () => {
  await f.authSession({ userId: author, lastSeenAt: daysAgo(2), expiresAt: daysAgo(1) });
  const active = await f.authSession({
    userId: author,
    lastSeenAt: NOW,
    expiresAt: new Date(NOW.getTime() + 1),
  });
  expect(await purge()).toBe(1);
  expect((await prisma.authSession.findMany()).map((row) => row.id)).toEqual([active.id]);
});
