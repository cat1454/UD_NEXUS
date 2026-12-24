import { createHash, randomUUID } from "node:crypto";

import { SUBMISSION_FILE_SCAN } from "@ud-nexus/core";
import { inspectPdf } from "@ud-nexus/core/pdf";
import { createIsolatedTestDatabase, createTestFactories } from "@ud-nexus/db/testing/factories";
import type { ObjectStorage } from "@ud-nexus/object-storage";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { outboxPoll } from "./poll";
import {
  createSubmissionFileScan,
  enqueuePendingSubmissionFileScans,
} from "./submission-file-scan";

const contents =
  "%PDF-1.7\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n" +
  "2 0 obj\n<</Type/Pages/Kids[]/Count 0>>\nendobj\n%%EOF\n";
const activeContents = contents.replace("/Pages 2", "/OpenAction<</S/JavaScript/JS(1)>>/Pages 2");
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

async function createPendingFile(body = contents, mimeType = "application/pdf") {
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
      mimeType,
      sizeBytes: BigInt(Buffer.byteLength(body)),
      sha256: createHash("sha256").update(body).digest("hex"),
    },
  });
}

function setup(body = contents, inspect = vi.fn(inspectPdf)) {
  const storage: ObjectStorage = {
    get: vi.fn(() => Promise.resolve(new Blob([body]).stream())),
    put: vi.fn(),
    delete: vi.fn(),
  };
  let now = Date.now() + 1000;
  const consumer = createSubmissionFileScan(db.prisma, () => storage, inspect);
  const poll = outboxPoll(db.prisma, new Map([[SUBMISSION_FILE_SCAN, consumer]]), {
    logger: { info: () => {}, error: () => {} },
    clock: () => new Date(now),
  });
  return { inspect, consumer, poll, advance: (ms: number) => (now += ms) };
}

it("backfills existing pending files once, retries a temporary outage and ignores redelivery", async () => {
  const file = await createPendingFile();
  const { inspect, consumer, poll, advance } = setup();
  inspect.mockRejectedValueOnce(new Error("temporary failure"));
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
  expect(inspect).toHaveBeenCalledTimes(2);
  expect(
    await db.prisma.submissionFile.findUniqueOrThrow({ where: { id: file.id } }),
  ).toMatchObject({
    scanStatus: "CLEAN",
  });
});

it.each([
  ["a PDF with active content", activeContents, "application/pdf"],
  ["a file that is not a PDF", "PK", "image/png"],
])("rejects %s left pending by an earlier version", async (_, body, mimeType) => {
  const file = await createPendingFile(body, mimeType);
  const { poll } = setup(body);
  await enqueuePendingSubmissionFileScans(db.prisma);
  await poll.run();
  expect(
    await db.prisma.submissionFile.findUniqueOrThrow({ where: { id: file.id } }),
  ).toMatchObject({
    scanStatus: "INFECTED",
  });
});

it("keeps a file pending when S3 returns different bytes of the same size", async () => {
  const file = await createPendingFile();
  const { poll } = setup(contents.replace("1.7", "1.6"));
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

it("finishes delivery when DELETE removed the row during the check", async () => {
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
    undefined,
    vi.fn<typeof inspectPdf>(async (bytes) => {
      const verdict = await inspectPdf(bytes);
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
