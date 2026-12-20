import { createHash, randomUUID } from "node:crypto";

import { SUBMISSION_FILE_SCAN } from "@ud-nexus/core";
import { createIsolatedTestDatabase, createTestFactories } from "@ud-nexus/db/testing/factories";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { ScanFile } from "../submissions/clamav";
import { outboxPoll } from "./poll";
import {
  createSubmissionFileScan,
  enqueuePendingSubmissionFileScans,
} from "./submission-file-scan";

const contents = "%PDF-1.7\n%%EOF\n";
let db: Awaited<ReturnType<typeof createIsolatedTestDatabase>>;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t084");
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

async function createPendingFile() {
  const f = createTestFactories(db.prisma);
  const uploader = await f.user();
  const competition = await f.competition();
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      opensAt: new Date("2027-01-02"),
      submissionDeadline: new Date("2027-01-09"),
    },
  });
  const team = await db.prisma.team.create({
    data: { competitionId: competition.id, name: "T-084", source: "DIRECT" },
  });
  const submission = await db.prisma.submission.create({
    data: { roundId: round.id, teamId: team.id },
  });
  return db.prisma.submissionFile.create({
    data: {
      submissionId: submission.id,
      uploadedById: uploader.id,
      storageKey: "submissions/" + randomUUID(),
      originalName: "test.pdf",
      mimeType: "application/pdf",
      sizeBytes: BigInt(Buffer.byteLength(contents)),
      sha256: createHash("sha256").update(contents).digest("hex"),
    },
  });
}

const cleanScan: ScanFile = async (chunks) => {
  for await (const chunk of chunks) expect(chunk.byteLength).toBeGreaterThan(0);
  return "CLEAN";
};

function setup(scan = vi.fn(cleanScan), body = contents) {
  const storage: ObjectStorage = {
    get: vi.fn(() => Promise.resolve(new Blob([body]).stream())),
    put: vi.fn(),
    delete: vi.fn(),
  };
  let now = Date.now() + 1000;
  const consumer = createSubmissionFileScan(db.prisma, () => storage, scan);
  const poll = outboxPoll(db.prisma, new Map([[SUBMISSION_FILE_SCAN, consumer]]), {
    logger: { info: () => {}, error: () => {} },
    clock: () => new Date(now),
  });
  return { scan, consumer, poll, advance: (ms: number) => (now += ms) };
}

it("backfills existing pending files once, retries a temporary outage and ignores redelivery", async () => {
  const file = await createPendingFile();
  const { scan, consumer, poll, advance } = setup();
  scan.mockRejectedValueOnce(new Error("clamd unavailable"));
  expect(await enqueuePendingSubmissionFileScans(db.prisma)).toBe(1);
  expect(await enqueuePendingSubmissionFileScans(db.prisma)).toBe(0);
  await poll.run();
  expect(await db.prisma.outboxEvent.findFirstOrThrow()).toMatchObject({
    status: "PENDING",
    attempts: 1,
    lastError: "DELIVERY_FAILED",
  });
  expect(
    await db.prisma.submissionFile.findUniqueOrThrow({ where: { id: file.id } }),
  ).toMatchObject({
    scanStatus: "PENDING",
  });
  advance(1000);
  await poll.run();
  const delivered = await db.prisma.outboxEvent.findFirstOrThrow();
  expect(delivered).toMatchObject({ status: "DONE", attempts: 2 });
  await consumer(delivered);
  expect(scan).toHaveBeenCalledTimes(2);
  expect(
    await db.prisma.submissionFile.findUniqueOrThrow({ where: { id: file.id } }),
  ).toMatchObject({
    scanStatus: "CLEAN",
  });
});

it("keeps a file pending when S3 returns different bytes of the same size", async () => {
  const file = await createPendingFile();
  const { poll } = setup(undefined, contents.replace("1.7", "1.6"));
  await enqueuePendingSubmissionFileScans(db.prisma);
  await poll.run();
  expect(await db.prisma.outboxEvent.findFirstOrThrow()).toMatchObject({
    status: "PENDING",
    lastError: "DELIVERY_FAILED",
  });
  expect(
    await db.prisma.submissionFile.findUniqueOrThrow({ where: { id: file.id } }),
  ).toMatchObject({
    scanStatus: "PENDING",
  });
});

it("finishes delivery when DELETE removed the row while clamd was scanning", async () => {
  const file = await createPendingFile();
  let startScan!: () => void;
  let finishScan!: () => void;
  const scanning = new Promise<void>((resolve) => {
    startScan = resolve;
  });
  const deleted = new Promise<void>((resolve) => {
    finishScan = resolve;
  });
  const { poll } = setup(
    vi.fn<ScanFile>(async (chunks) => {
      const verdict = await cleanScan(chunks);
      startScan();
      await deleted;
      return verdict;
    }),
  );
  await enqueuePendingSubmissionFileScans(db.prisma);
  const running = poll.run();
  try {
    await Promise.race([scanning, running]);
    await db.prisma.submissionFile.delete({ where: { id: file.id } });
  } finally {
    finishScan();
    await running;
  }
  expect(await db.prisma.submissionFile.findUnique({ where: { id: file.id } })).toBeNull();
  expect(await db.prisma.outboxEvent.findFirstOrThrow()).toMatchObject({
    status: "DONE",
    attempts: 1,
  });
});
