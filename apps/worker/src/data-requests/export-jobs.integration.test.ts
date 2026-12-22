// T-045: trích xuất dữ liệu cá nhân qua Outbox và dọn tệp hết hạn, trên PostgreSQL thật.
import { DATA_EXPORT_REQUESTED, dataExportExpiresAt } from "@ud-nexus/core";
import { enqueueEvent, type PersonalDataExport } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
  type TestFactories,
} from "@ud-nexus/db/testing/factories";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { outboxPoll } from "../outbox/poll";
import { createDataExportJobs } from "./export-jobs";

const START = new Date("2026-12-22T03:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const files = new Map<string, string>();
const at = (offsetMs: number) => new Date(START.getTime() + offsetMs);

let db: IsolatedTestDatabase;
let factories: TestFactories;
let now = START;
let isStorageDown = false;

function guard(): Promise<void> {
  return isStorageDown ? Promise.reject(new Error("S3 down")) : Promise.resolve();
}
const storage: ObjectStorage = {
  put: async (key, bytes) => {
    await guard();
    files.set(key, new TextDecoder().decode(bytes));
  },
  get: () => Promise.reject(new Error("không dùng")),
  delete: async (key) => {
    await guard();
    files.delete(key);
  },
};
const exportsJobs = createDataExportJobs({
  prisma: () => db.prisma,
  storage: () => storage,
  logger,
  now: () => now,
});

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t045_worker");
});
beforeEach(async () => {
  await db.reset();
  factories = createTestFactories(db.prisma);
  files.clear();
  now = START;
  isStorageDown = false;
});
afterAll(async () => {
  await db?.drop();
});

async function requestExport(userId: string): Promise<string> {
  return db.prisma.$transaction(async (tx) => {
    const { id } = await tx.dataRequest.create({
      data: { userId, kind: "EXPORT", requestedAt: now },
    });
    await enqueueEvent(tx, {
      aggregateType: "data_request",
      aggregateId: id,
      eventType: DATA_EXPORT_REQUESTED,
      payload: {},
      availableAt: now,
      idempotencyKey: `data-request:${id}`,
    });
    return id;
  });
}

const poll = () =>
  outboxPoll(db.prisma, exportsJobs.outboxHandlers, { logger, clock: () => now }).run();
const find = (id: string) => db.prisma.dataRequest.findUniqueOrThrow({ where: { id } });

async function exported(userId: string) {
  const id = await requestExport(userId);
  await poll();
  const row = await find(id);
  expect(row.status).toBe("DONE");
  const text = files.get(row.exportFileKey ?? "") ?? "";
  return { row, text, data: JSON.parse(text) as PersonalDataExport };
}

/** Hai người cùng đội, cùng phòng, cùng kênh; mỗi người có nội dung riêng mang tiền tố của mình. */
async function seedActivity() {
  const university = await factories.university();
  const make = (key: string) =>
    factories.user({
      universityId: university.id,
      fullName: `${key} Họ Tên`,
      email: `${key}@example.com`,
      bio: `${key}-bio`,
    });
  const [me, peer] = [await make("me"), await make("peer")];
  const unit = await factories.organizerUnit({
    universityId: university.id,
    contactUserId: peer.id,
  });
  const competition = await factories.competition({
    organizerUnitId: unit.id,
    createdById: peer.id,
  });
  const round = (seq: number) =>
    db.prisma.round.create({
      data: {
        competitionId: competition.id,
        seq,
        name: `Vòng ${seq}`,
        opensAt: at(-10 * DAY),
        submissionDeadline: at(10 * DAY),
      },
    });
  const team = await db.prisma.team.create({
    data: { competitionId: competition.id, name: "Đội Sông Hàn", source: "DIRECT" },
  });
  const member = (userId: string, role: string, leftAt?: Date) =>
    db.prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        universityId: university.id,
        userId,
        role,
        joinedAt: at(-9 * DAY),
        leftAt: leftAt ?? null,
      },
    });
  await member(peer.id, "LEADER");
  await member(me.id, "MEMBER", at(-2 * DAY));

  // Vòng 1 nộp khi `me` còn trong đội; vòng 2 đội lập sau khi `me` rời.
  const first = await db.prisma.submission.create({
    data: {
      teamId: team.id,
      roundId: (await round(1)).id,
      status: "SUBMITTED",
      currentVersionNo: 3,
      submittedVersionNo: 2,
      submittedAt: at(-3 * DAY),
      submittedById: peer.id,
    },
  });
  const second = await db.prisma.submission.create({
    data: { teamId: team.id, roundId: (await round(2)).id, createdAt: at(-DAY) },
  });
  const version = (submissionId: string, versionNo: number, createdById: string, text: string) =>
    db.prisma.submissionVersion.create({
      data: { submissionId, versionNo, createdById, source: "MANUAL", content: { text } },
    });
  await version(first.id, 1, me.id, "me-draft");
  await version(first.id, 2, peer.id, "team-official");
  await version(first.id, 3, peer.id, "peer-later-draft");
  await version(second.id, 1, peer.id, "peer-after-leave");

  const session = await factories.dropSession({ competitionId: competition.id });
  const room = await db.prisma.dropRoom.create({
    data: {
      sessionId: session.id,
      kind: "ONE_ON_ONE",
      discussionEndsAt: at(-HOUR),
      choiceEndsAt: at(-HOUR),
    },
  });
  const connection = await db.prisma.savedConnection.create({
    data: { roomId: room.id, createdAt: START, expiresAt: at(7 * DAY) },
  });
  const post = await db.prisma.feedPost.create({ data: { authorId: me.id, body: "me-post" } });
  const comment = await db.prisma.feedComment.create({
    data: { postId: post.id, authorId: peer.id, directionTag: "RISK", body: "peer-comment" },
  });
  await db.prisma.feedComment.create({
    data: { postId: post.id, authorId: me.id, directionTag: "RISK", body: "me-comment" },
  });
  const feedConnection = await db.prisma.feedConnection.create({
    data: {
      postId: post.id,
      commentId: comment.id,
      posterId: me.id,
      commenterId: peer.id,
      requesterId: peer.id,
      status: "OPEN",
      requestExpiresAt: at(DAY),
      openedAt: START,
      expiresAt: at(3 * DAY),
      revealDeadline: at(4 * DAY),
    },
  });
  for (const [key, user] of [
    ["me", me],
    ["peer", peer],
  ] as const) {
    const participant = await db.prisma.dropParticipant.create({
      data: {
        roomId: room.id,
        sessionId: session.id,
        userId: user.id,
        alias: `${key}-alias`,
        side: "SOLO",
        isDecider: true,
      },
    });
    for (const [label, purgeAfter] of [
      ["live", at(DAY)],
      ["expired", at(-1)],
    ] as const) {
      await db.prisma.dropMessage.create({
        data: {
          roomId: room.id,
          participantId: participant.id,
          kind: "USER",
          body: `${key}-room-${label}`,
          purgeAfter,
        },
      });
      await db.prisma.savedConnectionMessage.create({
        data: {
          connectionId: connection.id,
          participantId: participant.id,
          body: `${key}-saved-${label}`,
          purgeAfter,
        },
      });
      await db.prisma.feedConnectionMessage.create({
        data: {
          connectionId: feedConnection.id,
          senderId: user.id,
          body: `${key}-feed-${label}`,
          purgeAfter,
        },
      });
    }
    await db.prisma.takeawayCard.create({
      data: { userId: user.id, roomId: room.id, prompt: "Đề", ownStatement: `${key}-card` },
    });
  }
  return { me, peer };
}

describe("tạo tệp xuất", () => {
  it("có đủ các nhóm dữ liệu của tiêu chí, không có danh tính hay tin của người khác", async () => {
    const { me } = await seedActivity();
    const { row, text, data } = await exported(me.id);

    expect(row.exportExpiresAt).toEqual(dataExportExpiresAt(START));
    expect(data.profile).toMatchObject({ email: "me@example.com", bio: "me-bio" });
    expect(data.teams).toMatchObject([{ name: "Đội Sông Hàn", role: "MEMBER" }]);
    expect(data.feedPosts.map((x) => x.body)).toEqual(["me-post"]);
    expect(data.feedComments.map((x) => x.body)).toEqual(["me-comment"]);
    expect(data.takeawayCards.map((x) => x.ownStatement)).toEqual(["me-card"]);
    const bodies = (rows: { body: string }[]) => rows.map((x) => x.body);
    expect(bodies(data.messages.dropRoomMessages)).toEqual(["me-room-live"]);
    expect(bodies(data.messages.savedConnectionMessages)).toEqual(["me-saved-live"]);
    expect(bodies(data.messages.feedConnectionMessages)).toEqual(["me-feed-live"]);
    expect(text).not.toMatch(/peer[-@ ]/);
  });

  it("lịch sử nộp bài gồm bản mình lưu và bản đội đã nộp khi còn trong đội", async () => {
    const { me } = await seedActivity();
    const { data } = await exported(me.id);
    const submissions = data.teams[0]?.submissions ?? [];
    expect(submissions.map((x) => x.round)).toEqual(["Vòng 1"]);
    expect(submissions[0]?.versions).toMatchObject([
      { versionNo: 1, savedByMe: true, isSubmitted: false, content: { text: "me-draft" } },
      { versionNo: 2, savedByMe: false, isSubmitted: true, content: { text: "team-official" } },
    ]);
  });

  it("kho lỗi thì thử lại với cùng khóa tệp và cuối cùng xong", async () => {
    const user = await factories.user();
    const id = await requestExport(user.id);
    isStorageDown = true;
    await poll();
    const failed = await find(id);
    expect(failed.status).toBe("PROCESSING");
    expect(failed.exportFileKey).not.toBeNull();

    isStorageDown = false;
    now = at(DAY);
    await poll();
    const done = await find(id);
    expect(done).toMatchObject({ status: "DONE", exportFileKey: failed.exportFileKey });
    expect([...files.keys()]).toEqual([failed.exportFileKey]);
  });

  it("tài khoản đã ẩn danh hóa thì từ chối, không tạo tệp", async () => {
    const user = await factories.user({ anonymizedAt: START });
    const id = await requestExport(user.id);
    await poll();
    expect((await find(id)).status).toBe("REJECTED");
    expect(files.size).toBe(0);
  });
});

describe("dọn tệp xuất", () => {
  it("xóa tệp đúng khi hết 7 ngày, giữ bản ghi yêu cầu", async () => {
    const user = await factories.user();
    const { row } = await exported(user.id);
    now = at(7 * DAY - 1);
    expect(await exportsJobs.sweep()).toBe(0);
    expect(files.size).toBe(1);

    now = at(7 * DAY);
    expect(await exportsJobs.sweep()).toBe(1);
    expect(files.size).toBe(0);
    expect(await find(row.id)).toMatchObject({ status: "DONE", exportFileKey: null });
    expect(await exportsJobs.sweep()).toBe(0);
  });

  it("kho lỗi khi xóa thì giữ khóa tệp để lượt sau xóa lại", async () => {
    const user = await factories.user();
    const { row } = await exported(user.id);
    now = at(8 * DAY);
    isStorageDown = true;
    expect(await exportsJobs.sweep()).toBe(0);
    expect((await find(row.id)).exportFileKey).toBe(row.exportFileKey);
    isStorageDown = false;
    expect(await exportsJobs.sweep()).toBe(1);
    expect(files.size).toBe(0);
  });

  it("sự kiện FAILED thì đóng yêu cầu để người dùng gửi lại được", async () => {
    const user = await factories.user();
    const id = await requestExport(user.id);
    expect(await exportsJobs.sweep()).toBe(0);
    await db.prisma.outboxEvent.updateMany({ data: { status: "FAILED" } });
    await exportsJobs.sweep();
    const row = await find(id);
    expect(row.status).toBe("REJECTED");
    expect(row.rejectReason).not.toBeNull();
    await expect(requestExport(user.id)).resolves.toBeTruthy();
  });
});

describe("ràng buộc data_requests", () => {
  it("CSDL chặn hai yêu cầu mở cùng loại, loại lạ và REJECTED thiếu lý do", async () => {
    const { id: userId } = await factories.user();
    const create = (data: object) =>
      db.prisma.dataRequest.create({ data: { userId, kind: "EXPORT", ...data } });
    await create({});
    await expect(create({ status: "PROCESSING" })).rejects.toThrow();
    await expect(create({ kind: "OTHER" })).rejects.toThrow();
    await expect(create({ status: "UNKNOWN" })).rejects.toThrow();
    await expect(create({ status: "REJECTED" })).rejects.toThrow();
    await expect(create({ status: "REJECTED", rejectReason: "Lý do" })).resolves.toBeTruthy();
  });
});
