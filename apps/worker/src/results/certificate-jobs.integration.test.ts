// T-118: kết xuất chứng nhận qua Outbox trên PostgreSQL thật, kho tệp giả lập trong bộ nhớ.
import { buildCertificateEvent } from "@ud-nexus/core";
import { enqueueEvent } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { outboxPoll } from "../outbox/poll";
import { createCertificateJobs } from "./certificate-jobs";

const PUBLISHED_AT = new Date("2026-12-20T03:00:00Z");
const RETRY_AFTER_MS = 24 * 3_600_000;
const PNG_SIGNATURE = "89504e470d0a1a0a";
const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
const files = new Map<string, { bytes: Uint8Array; contentType: string }>();
let isStorageDown = false;
let now = new Date();
let db: IsolatedTestDatabase;

const storage: ObjectStorage = {
  put: (key, bytes, contentType) => {
    if (isStorageDown) return Promise.reject(new Error("S3 down"));
    files.set(key, { bytes, contentType });
    return Promise.resolve();
  },
  get: () => Promise.reject(new Error("không dùng")),
  delete: () => Promise.reject(new Error("không dùng")),
};
const certificates = createCertificateJobs({ prisma: () => db.prisma, storage: () => storage });
const poll = () =>
  outboxPoll(db.prisma, certificates.outboxHandlers, { logger, clock: () => now }).run();
const sweep = () => certificates.startupSweep.run({ queue: undefined as never });
const keyOf = async (id: string) =>
  (await db.prisma.competitionResult.findUniqueOrThrow({ where: { id } })).certificateKey;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t118_worker");
});
beforeEach(async () => {
  await db.reset();
  files.clear();
  isStorageDown = false;
  // Sự kiện đến hạn theo đồng hồ CSDL nên giờ giả phải nhích lên trước.
  now = new Date(Date.now() + 60_000);
});
afterAll(async () => {
  await db?.drop();
});

async function seedResult(outcome: "AWARDED" | "ELIMINATED", status = "PUBLISHED") {
  const p = db.prisma;
  const factories = createTestFactories(p);
  const competition = await factories.competition();
  const round = await p.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Chung kết",
      opensAt: new Date("2026-12-01T00:00:00Z"),
      submissionDeadline: new Date("2026-12-10T00:00:00Z"),
      judgingDeadline: new Date("2026-12-15T00:00:00Z"),
      status: "JUDGING",
    },
  });
  const team = await p.team.create({
    data: { competitionId: competition.id, name: "Đội Sóng", source: "DIRECT", status: "ELIGIBLE" },
  });
  return p.competitionResult.create({
    data: {
      competitionId: competition.id,
      roundId: round.id,
      teamId: team.id,
      outcome,
      awardTitle: outcome === "AWARDED" ? "Giải Nhất" : null,
      status,
      publishedAt: status === "PUBLISHED" ? PUBLISHED_AT : null,
    },
  });
}
const request = (id: string) =>
  db.prisma.$transaction((tx) => enqueueEvent(tx, buildCertificateEvent(id)));

it("kết xuất ảnh PNG, ghi kho tệp rồi mới gắn khóa vào kết quả; chạy lại không vẽ lại", async () => {
  const { id } = await seedResult("AWARDED");
  await request(id);
  await poll();

  const key = `certificates/${id}.png`;
  expect(await keyOf(id)).toBe(key);
  const file = files.get(key)!;
  expect(file.contentType).toBe("image/png");
  expect(Buffer.from(file.bytes.subarray(0, 8)).toString("hex")).toBe(PNG_SIGNATURE);

  files.clear();
  await db.prisma.outboxEvent.updateMany({ data: { status: "PENDING", processedAt: null } });
  await poll();
  expect(files.size).toBe(0);
});

it("không kết xuất cho đội dừng bước hoặc kết quả chưa công bố (QT10)", async () => {
  const results = [await seedResult("ELIMINATED"), await seedResult("AWARDED", "STAGED")];
  for (const { id } of results) await request(id);
  await poll();
  expect(await db.prisma.outboxEvent.count({ where: { status: "PENDING" } })).toBe(0);
  expect(files.size).toBe(0);
  for (const { id } of results) expect(await keyOf(id)).toBeNull();
  expect(await sweep()).toBe(0);
});

it("kho tệp lỗi: chưa gắn khóa, lượt sau thử lại thành công", async () => {
  const { id } = await seedResult("AWARDED");
  await request(id);
  isStorageDown = true;
  await poll();
  expect(await keyOf(id)).toBeNull();

  isStorageDown = false;
  now = new Date(now.getTime() + RETRY_AFTER_MS);
  await poll();
  expect(await keyOf(id)).not.toBeNull();
});

it("quét bù tạo chứng nhận cho kết quả cũ và mở lại sự kiện đã hỏng hẳn", async () => {
  const legacy = await seedResult("AWARDED");
  const failed = await seedResult("AWARDED");
  await request(failed.id);
  await db.prisma.outboxEvent.updateMany({
    data: { status: "FAILED", attempts: 10, lastError: "RETRY_LIMIT" },
  });

  expect(await sweep()).toBe(2);
  await poll();
  expect(await keyOf(legacy.id)).not.toBeNull();
  expect(await keyOf(failed.id)).not.toBeNull();
  expect(await sweep()).toBe(0);
});
