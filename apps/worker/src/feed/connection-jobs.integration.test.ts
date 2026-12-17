// Quét kênh Bảng tin (T-104) trên PostgreSQL và Redis thật: hết hạn, nhắc còn 12 giờ, chạy lặp không phát
// trùng, lỗi phát được thử lại ở lượt sau.

import { readRedisUrl, type ConnectionsBridgeMessage } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type { Logger } from "../logger";

import { createFeedConnectionJobs, createRedisNoticeMarkers } from "./connection-jobs";

const HOUR = 3_600_000;
const NOW = new Date("2026-12-20T00:00:00Z");
const silent: Logger = { info: () => {}, error: () => {} };

let db: TestDatabase;
let prisma: PrismaClient;
let redis: Redis;
let poster = "";
let commenter = "";
let published: ConnectionsBridgeMessage[] = [];
let isPublishBroken = false;
const realUsers = new Set<string>();

const jobs = () =>
  createFeedConnectionJobs({
    prisma: () => prisma,
    publish: (message) => {
      if (isPublishBroken) return Promise.reject(new Error("Redis hỏng"));
      published.push(message);
      return Promise.resolve();
    },
    markers: createRedisNoticeMarkers(redis),
    logger: silent,
    clock: () => NOW,
  });

async function channel(
  status: string,
  times: { opened?: number; expires?: number; request?: number },
) {
  const post = await prisma.feedPost.create({ data: { authorId: poster, body: "Ý tưởng" } });
  const comment = await prisma.feedComment.create({
    data: { postId: post.id, authorId: commenter, directionTag: "RISK", body: "Góp ý" },
  });
  const expiresAt =
    times.expires === undefined ? null : new Date(NOW.getTime() + times.expires * HOUR);
  return prisma.feedConnection.create({
    data: {
      postId: post.id,
      commentId: comment.id,
      posterId: poster,
      commenterId: commenter,
      requesterId: commenter,
      status,
      requestExpiresAt: new Date(NOW.getTime() + (times.request ?? 24) * HOUR),
      ...(expiresAt
        ? {
            openedAt: new Date(expiresAt.getTime() - 72 * HOUR),
            expiresAt,
            revealDeadline: new Date(expiresAt.getTime() + 24 * HOUR),
          }
        : {}),
    },
  });
}
const events = (id: string) => published.filter((m) => m.payload.channelId === id);

beforeAll(async () => {
  db = await createTestDatabase("it_t104_worker");
  prisma = db.prisma;
  redis = new Redis(readRedisUrl(process.env));
  const university = await prisma.university.create({ data: { code: "DUT", name: "DUT" } });
  const make = (key: string) =>
    prisma.user.create({
      data: {
        universityId: university.id,
        email: `${key}@example.com`,
        fullName: key,
        authProvider: "GOOGLE",
        providerSubject: key,
        verificationStatus: "DOMAIN_VERIFIED",
      },
    });
  poster = (await make("poster")).id;
  commenter = (await make("commenter")).id;
  realUsers.add(poster).add(commenter);
}, 120000);
beforeEach(() => {
  published = [];
  isPublishBroken = false;
});
afterAll(async () => {
  await redis?.quit();
  await db?.drop();
});

describe("feed connection sweep", () => {
  it("expires unanswered requests silently", async () => {
    const row = await channel("REQUESTED", { request: -1 });
    const report = await jobs().sweep();
    expect(report.requestsExpired).toBeGreaterThanOrEqual(1);
    expect((await prisma.feedConnection.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      "REQUEST_EXPIRED",
    );
    expect(events(row.id)).toHaveLength(0);
  });

  it("expires 72-hour channels and announces EXPIRED exactly once across repeated runs", async () => {
    const row = await channel("OPEN", { expires: -1 });
    const sweeper = jobs();
    await sweeper.sweep();
    await sweeper.sweep();
    await jobs().sweep();
    expect((await prisma.feedConnection.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      "EXPIRED",
    );
    const sent = events(row.id);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.payload).toMatchObject({
      channelType: "FEED",
      channelId: row.id,
      status: "EXPIRED",
      revealed: false,
    });
    expect(sent[0]?.payload).toMatchObject({
      choiceDeadlineAt: new Date(NOW.getTime() + 23 * HOUR).toISOString(),
    });
  });

  it("announces a channel that Web already moved to EXPIRED, but not once the reveal window is over", async () => {
    const lazy = await channel("EXPIRED", { expires: -2 });
    const over = await channel("EXPIRED", { expires: -30 });
    await jobs().sweep();
    expect(events(lazy.id)).toHaveLength(1);
    expect(events(over.id)).toMatchObject([{ payload: { status: "CLOSED" } }]);
  });

  it("closes at hour 96, retries a failed WS-16 and never replays a delivered closure", async () => {
    const row = await channel("OPEN", { expires: 0 });
    const deadline = row.revealDeadline!;
    await jobs().sweep();
    await jobs().sweep(new Date(deadline.getTime() - 1));
    expect(events(row.id)).toMatchObject([{ payload: { status: "EXPIRED" } }]);
    isPublishBroken = true;
    await jobs().sweep(deadline);
    isPublishBroken = false;
    expect((await prisma.feedConnection.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      "CLOSED",
    );
    expect(events(row.id)).toHaveLength(1);
    const retry = new Date(deadline.getTime() + 60_000);
    await Promise.all([jobs().sweep(retry), jobs().sweep(retry)]);
    await jobs().sweep(retry);
    expect(events(row.id)).toMatchObject([
      { payload: { status: "EXPIRED" } },
      { payload: { channelId: row.id, status: "CLOSED", revealed: false } },
    ]);
  });

  it("catches up late without replaying EXPIRED or closing revealed channels", async () => {
    const late = await channel("OPEN", { expires: -200 });
    const revealed = await channel("REVEALED", { expires: -30 });
    await jobs().sweep();
    expect(events(late.id)).toMatchObject([{ payload: { status: "CLOSED" } }]);
    expect(events(revealed.id)).toHaveLength(0);
    expect(
      (await prisma.feedConnection.findUniqueOrThrow({ where: { id: revealed.id } })).status,
    ).toBe("REVEALED");
  });

  it("reminds once when 12 hours or less remain", async () => {
    const soon = await channel("OPEN", { expires: 11 });
    const later = await channel("OPEN", { expires: 13 });
    const sweeper = jobs();
    await sweeper.sweep();
    await sweeper.sweep();
    expect(events(soon.id)).toHaveLength(1);
    expect(events(soon.id)[0]?.payload).toMatchObject({ status: "OPEN" });
    expect(events(later.id)).toHaveLength(0);
  });

  it("retries a notice that failed to publish and never throws", async () => {
    const row = await channel("OPEN", { expires: 5 });
    isPublishBroken = true;
    await expect(jobs().sweep()).resolves.toBeDefined();
    expect(events(row.id)).toHaveLength(0);
    isPublishBroken = false;
    await jobs().sweep();
    expect(events(row.id)).toHaveLength(1);
  });

  it("continues past the first 200 matching channels", async () => {
    const rows = [];
    for (let i = 0; i < 201; i += 1) rows.push(await channel("OPEN", { expires: 3 }));
    await jobs().sweep();
    for (const row of rows) expect(events(row.id)).toHaveLength(1);
  }, 60_000);

  it("never puts user identifiers in an event", async () => {
    await channel("OPEN", { expires: 2 });
    await jobs().sweep();
    expect(published.length).toBeGreaterThan(0);
    const raw = JSON.stringify(published);
    for (const id of realUsers) expect(raw).not.toContain(id);
  });
});
