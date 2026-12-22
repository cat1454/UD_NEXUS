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
import { seedActivity } from "./test-activity";

const START = new Date("2026-12-22T03:00:00Z");
const DAY = 24 * 3_600_000;
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const files = new Map<string, string>();
const at = (offsetMs: number) => new Date(START.getTime() + offsetMs);

let db: IsolatedTestDatabase;
let factories: TestFactories;
let now = START;
let isStorageDown = false;
let onPut: (() => Promise<void>) | undefined;

function guard(): Promise<void> {
  return isStorageDown ? Promise.reject(new Error("S3 down")) : Promise.resolve();
}
const storage: ObjectStorage = {
  put: async (key, bytes) => {
    await guard();
    files.set(key, new TextDecoder().decode(bytes));
    await onPut?.();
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
  onPut = undefined;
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

describe("tạo tệp xuất", () => {
  it("có đủ các nhóm dữ liệu của tiêu chí, không có danh tính hay tin của người khác", async () => {
    const { me } = await seedActivity(db.prisma, factories, START);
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
    const { me } = await seedActivity(db.prisma, factories, START);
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

  it("yêu cầu bị đóng trong lúc tải tệp lên thì không để lại tệp", async () => {
    const user = await factories.user();
    const id = await requestExport(user.id);
    onPut = async () => {
      await db.prisma.dataRequest.update({
        where: { id },
        data: { status: "REJECTED", rejectReason: "Đã xóa tài khoản" },
      });
    };
    await poll();
    expect((await find(id)).status).toBe("REJECTED");
    expect(files.size).toBe(0);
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
