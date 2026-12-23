// Job công bố kết quả hẹn giờ (T-065) trên PostgreSQL và Redis thật (hàng đợi BullMQ có tiền tố riêng).
import { randomUUID } from "node:crypto";

import { readRedisUrl } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createTestFactories } from "@ud-nexus/db/testing/factories";
import { approveCouncilDraft, finalizeRoundScoring } from "@ud-nexus/results-publisher/testing";
import { requestResultsPublish } from "@ud-nexus/results-publisher";
import { Queue, UnrecoverableError, Worker } from "bullmq";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { JobContext } from "../job-registry";
import { SCHEDULED_QUEUE } from "../job-runtime";
import type { Logger } from "../logger";

import { FAILED_RETRY_COOLDOWN_MS, createPublishResultsJobs, publishJobId } from "./publish-jobs";

const silentLogger: Logger = { info: () => {}, error: () => {} };
const HOUR_MS = 60 * 60_000;

class Postponed extends Error {
  constructor(readonly runAt: Date) {
    super("postponed");
  }
}
const context: JobContext = {
  jobId: "test",
  attemptsMade: 0,
  postpone: (runAt) => Promise.reject(new Postponed(runAt)),
};

let db: TestDatabase;
let prisma: PrismaClient;
let clock = new Date();
let seq = 0;
const prefix = `udn-t065-${randomUUID().slice(0, 8)}`;
let queue: Queue;

function jobs() {
  return createPublishResultsJobs({
    prisma: () => prisma,
    queue: () => queue,
    logger: silentLogger,
    now: () => clock,
  });
}
function handler() {
  const found = jobs().jobs.find((definition) => definition.name === "publish-results");
  if (found === undefined) throw new Error("Thiếu job publish-results");
  return (roundId: string) => found.handle({ roundId }, context);
}

beforeAll(async () => {
  db = await createTestDatabase("it_t065w");
  prisma = db.prisma;
  queue = new Queue(SCHEDULED_QUEUE, {
    connection: { url: readRedisUrl(process.env), maxRetriesPerRequest: null },
    prefix,
  });
}, 120_000);
afterAll(async () => {
  await queue?.obliterate({ force: true });
  await queue?.close();
  await db?.drop();
});

/** Vòng có hai đội ở trạng thái dự thảo; `publishAt` được ghi qua chính dịch vụ API-104. */
async function scheduledRound(publishAt: Date | null, now = new Date(publishAt ?? clock)) {
  const n = ++seq;
  const f = createTestFactories(prisma, { namespace: "wpub" + n });
  const university = await f.university();
  const owner = await f.user();
  const unit = await prisma.organizerUnit.create({
    data: {
      universityId: university.id,
      name: "BTC " + n,
      unitType: "CLUB",
      contactUserId: owner.id,
      contactName: owner.fullName,
      contactEmail: owner.email,
    },
  });
  await prisma.organizerMember.create({
    data: { organizerUnitId: unit.id, userId: owner.id, role: "LEAD" },
  });
  const competition = await prisma.competition.create({
    data: {
      organizerUnitId: unit.id,
      slug: "wpub-" + n,
      title: "Cuộc thi " + n,
      template: "HACKATHON_48H",
      registrationDeadline: new Date("2027-01-01"),
      minTeamSize: 1,
      maxTeamSize: 4,
      createdById: owner.id,
    },
  });
  const round = await prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      opensAt: new Date("2027-01-02"),
      submissionDeadline: new Date("2027-01-09"),
    },
  });
  for (const outcome of ["ADVANCED", "ELIMINATED"] as const) {
    const team = await prisma.team.create({
      data: { competitionId: competition.id, name: `${outcome}-${n}`, source: "DIRECT" },
    });
    const member = await f.user({ universityId: university.id });
    await prisma.teamMember.create({
      data: {
        teamId: team.id,
        competitionId: competition.id,
        userId: member.id,
        universityId: university.id,
        role: "LEADER",
      },
    });
    await prisma.submission.create({
      data: { teamId: team.id, roundId: round.id, status: "SUBMITTED" },
    });
    await prisma.competitionResult.create({
      data: { competitionId: competition.id, roundId: round.id, teamId: team.id, outcome },
    });
  }
  await finalizeRoundScoring(prisma, round.id);
  if (publishAt !== null) {
    await requestResultsPublish(prisma, {
      roundId: round.id,
      actorId: owner.id,
      actorRole: "LEAD",
      publishAt,
      now: new Date(publishAt.getTime() - HOUR_MS),
    });
  }
  void now;
  return round.id;
}

const statusOf = async (roundId: string) =>
  (await prisma.competitionResult.findMany({ where: { roundId }, select: { status: true } })).map(
    (row) => row.status,
  );

describe("job công bố hẹn giờ", () => {
  it("tới giờ thì công bố; chạy lặp không công bố hay thông báo lần hai", async () => {
    const publishAt = new Date("2027-02-01T10:00:00.000Z");
    const roundId = await scheduledRound(publishAt);
    clock = publishAt;

    await handler()(roundId);
    await handler()(roundId);

    expect(await statusOf(roundId)).toEqual(["PUBLISHED", "PUBLISHED"]);
    expect(
      await prisma.auditLog.count({ where: { targetId: roundId, action: "RESULTS_PUBLISHED" } }),
    ).toBe(1);
    expect(
      await prisma.outboxEvent.count({
        where: { idempotencyKey: { startsWith: `notify:results-published:${roundId}:` } },
      }),
    ).toBe(2);
  });

  it("chưa tới giờ thì hoãn tới giờ trong CSDL và không lộ kết quả", async () => {
    const publishAt = new Date("2027-02-02T10:00:00.000Z");
    const roundId = await scheduledRound(publishAt);
    clock = new Date(publishAt.getTime() - 1_000);

    await expect(handler()(roundId)).rejects.toMatchObject({ runAt: publishAt });

    expect(await statusOf(roundId)).toEqual(["STAGED", "STAGED"]);
  });

  it("vòng không còn giờ hẹn (đã hủy) thì bỏ qua", async () => {
    const roundId = await scheduledRound(new Date("2027-02-03T10:00:00.000Z"));
    await prisma.round.update({ where: { id: roundId }, data: { resultsPublishAt: null } });
    clock = new Date("2027-02-04T00:00:00.000Z");

    await handler()(roundId);

    expect(await statusOf(roundId)).toEqual(["STAGED", "STAGED"]);
  });
});

describe("vòng cần Trưởng BGK xác nhận (T-337)", () => {
  const publishAt = new Date("2027-02-05T10:00:00.000Z");

  /** Vòng đã duyệt và hẹn giờ qua chính dịch vụ API-104. */
  async function approvedRound() {
    const roundId = await scheduledRound(null);
    const { competition } = await prisma.round.findUniqueOrThrow({
      where: { id: roundId },
      select: { competition: { select: { id: true, createdById: true } } },
    });
    const actorId = competition.createdById;
    const chairId = await approveCouncilDraft(prisma, { roundId, draftAuthorId: actorId });
    await requestResultsPublish(prisma, {
      roundId,
      actorId,
      actorRole: "LEAD",
      publishAt,
      now: new Date(publishAt.getTime() - HOUR_MS),
    });
    clock = publishAt;
    return { roundId, chairId, competitionId: competition.id };
  }

  it("dự thảo còn đúng bản đã duyệt thì công bố", async () => {
    const { roundId } = await approvedRound();

    await handler()(roundId);

    expect(await statusOf(roundId)).toEqual(["PUBLISHED", "PUBLISHED"]);
  });

  it.each([
    {
      name: "dự thảo đã đổi",
      invalidate: ({ roundId }: Awaited<ReturnType<typeof approvedRound>>) =>
        prisma.competitionResult.updateMany({
          where: { roundId, outcome: "ADVANCED" },
          data: { publicSummary: "Sửa sau khi duyệt" },
        }),
    },
    {
      name: "Trưởng BGK phát sinh xung đột lợi ích",
      invalidate: async ({
        roundId,
        chairId,
        competitionId,
      }: Awaited<ReturnType<typeof approvedRound>>) => {
        const { teamId } = await prisma.competitionResult.findFirstOrThrow({ where: { roundId } });
        return prisma.judgeConflict.create({
          data: { competitionId, judgeId: chairId, teamId, kind: "OTHER", reason: "Người nhà" },
        });
      },
    },
  ])("$name thì job hủy lịch, giữ dự thảo và báo BTC", async ({ invalidate }) => {
    const approved = await approvedRound();
    const { roundId } = approved;
    await invalidate(approved);

    await handler()(roundId);
    await handler()(roundId);

    expect(await statusOf(roundId)).toEqual(["STAGED", "STAGED"]);
    expect(
      await prisma.round.findUniqueOrThrow({
        where: { id: roundId },
        select: {
          resultsPublishAt: true,
          resultsPublishedAt: true,
          councilState: true,
          approvedDigest: true,
        },
      }),
    ).toEqual({
      resultsPublishAt: null,
      resultsPublishedAt: null,
      councilState: "DRAFT",
      approvedDigest: null,
    });
    expect(
      await prisma.auditLog.count({
        where: { targetId: roundId, action: "RESULTS_APPROVAL_INVALID" },
      }),
    ).toBe(1);
    expect(
      await prisma.outboxEvent.count({
        where: {
          idempotencyKey: { startsWith: "notify:RESULTS_APPROVAL_INVALID:" },
          aggregateId: roundId,
        },
      }),
    ).toBe(1);
  });
});

describe("quét lịch công bố", () => {
  it("hẹn job đúng giờ; quét lại không nhân đôi; đổi giờ thì thay job; Redis mất thì dựng lại", async () => {
    // BullMQ so mốc với giờ thật lúc thêm job nên ca này dùng đồng hồ thật.
    clock = new Date();
    const publishAt = new Date(clock.getTime() + 2 * HOUR_MS);
    const roundId = await scheduledRound(publishAt);
    const jobId = publishJobId(roundId);

    expect(await jobs().sweep(queue)).toBeGreaterThanOrEqual(1);
    expect(await jobs().sweep(queue)).toBe(0);
    const first = await queue.getJob(jobId);
    expect(first?.name).toBe("publish-results");
    expect(
      Math.abs((first?.timestamp ?? 0) + (first?.delay ?? 0) - publishAt.getTime()),
    ).toBeLessThan(1_000);

    const later = new Date(publishAt.getTime() + HOUR_MS);
    await prisma.round.update({ where: { id: roundId }, data: { resultsPublishAt: later } });
    expect(await jobs().sweep(queue)).toBeGreaterThanOrEqual(1);
    const moved = await queue.getJob(jobId);
    expect(Math.abs((moved?.timestamp ?? 0) + (moved?.delay ?? 0) - later.getTime())).toBeLessThan(
      1_000,
    );

    await (await queue.getJob(jobId))?.remove();
    expect(await jobs().startupSweep.run({ queue })).toBeGreaterThanOrEqual(1);
    expect(await queue.getJob(jobId)).toBeDefined();
  });

  it("không hẹn vòng đã công bố hay chưa có giờ hẹn", async () => {
    clock = new Date();
    const published = await scheduledRound(new Date(clock.getTime() + 3 * HOUR_MS));
    await prisma.round.update({ where: { id: published }, data: { resultsPublishedAt: clock } });
    const unscheduled = await scheduledRound(null);

    await jobs().sweep(queue);

    expect(await queue.getJob(publishJobId(published))).toBeUndefined();
    expect(await queue.getJob(publishJobId(unscheduled))).toBeUndefined();
  });

  it("vòng quá giờ mà chưa có job (Worker tắt) được hẹn chạy ngay", async () => {
    clock = new Date();
    const roundId = await scheduledRound(new Date(clock.getTime() - HOUR_MS));
    await jobs().sweep(queue);
    const job = await queue.getJob(publishJobId(roundId));
    expect(job?.delay ?? Number.MAX_SAFE_INTEGER).toBeLessThanOrEqual(1);
  });

  it("job vừa thất bại hết lượt thử thì chờ hết thời gian nghỉ mới hẹn lại", async () => {
    clock = new Date();
    const roundId = await scheduledRound(new Date(clock.getTime() - HOUR_MS));
    await jobs().sweep(queue);
    const failing = new Worker(
      SCHEDULED_QUEUE,
      () => Promise.reject(new UnrecoverableError("giả lập")),
      { connection: { url: readRedisUrl(process.env), maxRetriesPerRequest: null }, prefix },
    );
    try {
      await expect
        .poll(async () => (await queue.getJob(publishJobId(roundId)))?.getState(), {
          timeout: 10_000,
        })
        .toBe("failed");
    } finally {
      await failing.close();
    }

    expect(await jobs().sweep(queue)).toBe(0);
    clock = new Date(Date.now() + FAILED_RETRY_COOLDOWN_MS + 1_000);
    expect(await jobs().sweep(queue)).toBeGreaterThanOrEqual(1);
  });
});
