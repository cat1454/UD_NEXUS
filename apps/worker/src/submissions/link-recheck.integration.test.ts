import { randomUUID } from "node:crypto";
import {
  SUBMISSION_LINK_FIX_EXPIRE_EVENT,
  SUBMISSION_LINK_RECHECK_EVENT,
  type SubmissionLinkVerificationResult,
} from "@ud-nexus/core";
import { enqueueEvent } from "@ud-nexus/db";
import {
  createIsolatedTestDatabase,
  createTestFactories,
  type IsolatedTestDatabase,
} from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { outboxPoll } from "../outbox/poll";
import { submissionLinkRecheckHandlers } from "./link-recheck";

let db: IsolatedTestDatabase;

beforeAll(async () => {
  db = await createIsolatedTestDatabase("it_t088_worker");
});
beforeEach(async () => {
  await db.reset();
});
afterAll(async () => {
  await db?.drop();
});

async function setup() {
  const factory = createTestFactories(db.prisma);
  const university = await factory.university();
  const leader = await factory.user({ universityId: university.id });
  const competition = await factory.competition({ status: "PUBLISHED" });
  const round = await db.prisma.round.create({
    data: {
      competitionId: competition.id,
      seq: 1,
      name: "Vòng 1",
      status: "CLOSED",
      opensAt: new Date("2026-12-01T00:00:00Z"),
      submissionDeadline: new Date("2026-12-16T00:00:00Z"),
    },
  });
  const team = await db.prisma.team.create({
    data: { competitionId: competition.id, name: "Đội kiểm thử", source: "DIRECT" },
  });
  await db.prisma.teamMember.create({
    data: {
      teamId: team.id,
      competitionId: competition.id,
      userId: leader.id,
      universityId: university.id,
      role: "LEADER",
    },
  });
  const { id: submissionId } = await db.prisma.submission.create({
    data: { teamId: team.id, roundId: round.id },
  });
  const publicLink = await db.prisma.submissionLink.create({
    data: {
      submissionId,
      fieldKey: "repo",
      url: "https://github.com/test/public",
      host: "github.com",
    },
  });
  const privateLinkId = randomUUID();
  const privateUrl = "https://drive.google.com/file/d/private";
  const linksSnapshot = [
    { linkId: publicLink.id, fieldKey: publicLink.fieldKey, url: publicLink.url },
    { linkId: privateLinkId, fieldKey: "deck", url: privateUrl },
  ];
  const content = { linksSnapshot, filesSnapshot: [], fields: { title: "Bản đã nộp" } };
  await db.prisma.submissionVersion.create({
    data: { submissionId, versionNo: 1, source: "OFFICIAL", createdById: leader.id, content },
  });
  await db.prisma.submission.update({
    where: { id: submissionId },
    data: { status: "SUBMITTED", submittedVersionNo: 1 },
  });
  const draftUrl = "https://drive.google.com/file/d/draft";
  const draft = await db.prisma.submissionLink.create({
    data: { submissionId, fieldKey: "deck", url: draftUrl, host: "drive.google.com" },
  });
  let ms = Date.parse("2026-12-17T12:00:00Z");
  const now = () => new Date(ms);
  const verifyLink = vi.fn((url: string): Promise<SubmissionLinkVerificationResult> => {
    const ok = url !== privateUrl;
    return Promise.resolve({
      ok,
      normalizedUrl: url,
      host: new URL(url).hostname,
      finalUrl: url,
      redirectCount: 0,
      checkedAt: now(),
      checkStatus: ok ? "PUBLIC_OK" : "PRIVATE",
      failureReason: ok ? null : "GOOGLE_LOGIN_REQUIRED",
    });
  });
  const handlers = submissionLinkRecheckHandlers({ prisma: db.prisma, now, verifyLink });
  const poll = outboxPoll(db.prisma, handlers, {
    logger: { info: () => {}, error: () => {} },
    clock: now,
  });
  const add = (submittedVersion = 1) =>
    db.prisma.$transaction((tx) =>
      enqueueEvent(tx, {
        aggregateType: "SUBMISSION",
        aggregateId: submissionId,
        eventType: SUBMISSION_LINK_RECHECK_EVENT,
        idempotencyKey: `recheck:${submissionId}:${submittedVersion}`,
        availableAt: now(),
        payload: { submissionId, submittedVersion },
      }),
    );
  const read = () => db.prisma.submission.findUniqueOrThrow({ where: { id: submissionId } });
  return {
    add,
    read,
    now,
    poll,
    handlers,
    verifyLink,
    publicLink,
    privateLinkId,
    privateUrl,
    content,
    leader,
    draft,
    draftUrl,
    advance: (millis: number) => {
      ms += millis;
    },
  };
}

it("quét URL của manifest, thử lại khi lỗi tạm thời và giữ một thông báo cùng một hạn khi giao lặp", async () => {
  const f = await setup();
  f.verifyLink.mockRejectedValueOnce(new Error("Temporary verification failure"));
  const event = await f.add();
  await f.poll.run();
  expect(await f.read()).toMatchObject({ status: "SUBMITTED", officialLinkCheck: null });
  expect(await db.prisma.notification.count()).toBe(0);
  expect(await db.prisma.outboxEvent.findUniqueOrThrow({ where: event })).toMatchObject({
    status: "PENDING",
    attempts: 1,
  });

  f.advance(1000);
  f.verifyLink.mockClear();
  await f.poll.run();
  const openedAt = f.now();
  expect(f.verifyLink.mock.calls.map(([url]) => url)).toEqual([f.publicLink.url, f.privateUrl]);
  expect(
    await db.prisma.submissionLink.findUniqueOrThrow({ where: { id: f.draft.id } }),
  ).toMatchObject({ url: f.draftUrl, checkStatus: "PENDING" });
  expect(
    await db.prisma.submissionLink.findUniqueOrThrow({ where: { id: f.publicLink.id } }),
  ).toMatchObject({ checkStatus: "PUBLIC_OK", recheckedBeforeJudgingAt: openedAt });
  expect(await db.prisma.submissionVersion.findFirstOrThrow()).toMatchObject({
    content: f.content,
  });
  const deadline = new Date(openedAt.getTime() + 86_400_000);
  expect(await f.read()).toMatchObject({
    status: "LINK_FIX_REQUIRED",
    linkFixDeadline: deadline,
    officialLinkCheck: {
      version: 1,
      links: [
        { linkId: f.publicLink.id, checkStatus: "PUBLIC_OK" },
        { linkId: f.privateLinkId, checkStatus: "PRIVATE" },
      ],
    },
  });
  const delivered = await db.prisma.outboxEvent.findUniqueOrThrow({ where: event });
  expect(delivered).toMatchObject({ status: "DONE", attempts: 2 });
  await f.handlers.get(SUBMISSION_LINK_RECHECK_EVENT)?.(delivered);
  expect(f.verifyLink).toHaveBeenCalledTimes(2);
  expect(await db.prisma.notification.findMany()).toMatchObject([
    { userId: f.leader.id, channel: "IN_APP", createdAt: openedAt },
  ]);
  expect(await db.prisma.outboxEvent.count({ where: { eventType: "NOTIFY" } })).toBe(1);
  expect(await f.read()).toMatchObject({ linkFixDeadline: deadline });

  f.advance(86_400_000);
  expect(await f.poll.run()).toBe(0);
  f.advance(1);
  await f.poll.run();
  const expiry = await db.prisma.outboxEvent.findFirstOrThrow({
    where: { eventType: SUBMISSION_LINK_FIX_EXPIRE_EVENT },
  });
  await f.handlers.get(SUBMISSION_LINK_FIX_EXPIRE_EVENT)?.(expiry);
  expect(expiry.status).toBe("DONE");
  expect(await f.read()).toMatchObject({ officialLinkCheck: { expiredAt: f.now().toISOString() } });
  expect(await db.prisma.auditLog.findMany()).toMatchObject([
    { action: "SUBMISSION_LINK_FIX_EXPIRED", afterData: { unresolvedLinkIds: [f.privateLinkId] } },
  ]);
});

it("giữ SUBMITTED nếu mọi URL công khai và bỏ qua lần giao lặp hoặc phiên bản cũ", async () => {
  const f = await setup();
  f.verifyLink.mockImplementation((url) =>
    Promise.resolve({
      ok: true,
      normalizedUrl: url,
      host: new URL(url).hostname,
      finalUrl: url,
      redirectCount: 0,
      checkedAt: f.now(),
      checkStatus: "PUBLIC_OK",
      failureReason: null,
    }),
  );
  await f.add(9);
  const event = await f.add();
  await f.poll.run();
  await f.handlers.get(SUBMISSION_LINK_RECHECK_EVENT)?.(
    await db.prisma.outboxEvent.findUniqueOrThrow({ where: event }),
  );
  expect(f.verifyLink).toHaveBeenCalledTimes(2);
  expect(await f.read()).toMatchObject({
    status: "SUBMITTED",
    linkFixDeadline: null,
    officialLinkCheck: {
      version: 1,
      links: [{ checkStatus: "PUBLIC_OK" }, { checkStatus: "PUBLIC_OK" }],
    },
  });
  expect(await db.prisma.notification.count()).toBe(0);
  expect(
    await db.prisma.outboxEvent.count({ where: { eventType: SUBMISSION_LINK_FIX_EXPIRE_EVENT } }),
  ).toBe(0);
});
