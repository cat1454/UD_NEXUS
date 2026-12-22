// T-085 trên PostgreSQL thật: Web Push trước, email dự phòng. Dịch vụ push và SMTP là bản giả ghi lại lượt gửi.
import { randomUUID } from "node:crypto";

import { buildNotifyEvent, type NotificationEventGroup, type PushMessage } from "@ud-nexus/core";
import { enqueueEvent } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createUser } from "@ud-nexus/db/testing/factories";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { outboxPoll } from "../outbox/poll";

import { notifyHandlers } from "./notify";
import type { PushResult, PushSender } from "./web-push";

const HOUR_MS = 60 * 60_000;
let db: TestDatabase;
let clockOffsetMs = 0;
/** Kết quả theo endpoint; không khai thì gửi được. */
let results: Map<string, PushResult>;
let pushed: { endpoint: string; message: PushMessage }[];
let mailed: string[];
let failMail: Set<string>;
const logError = vi.fn();

beforeAll(async () => {
  db = await createTestDatabase("it_t085w");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

beforeEach(() => {
  results = new Map();
  pushed = [];
  mailed = [];
  failMail = new Set();
  logError.mockClear();
});

const send: PushSender = (target, message) => {
  pushed.push({ endpoint: target.endpoint, message });
  return Promise.resolve(results.get(target.endpoint) ?? "SENT");
};

async function newUser(channels: Partial<Record<"WEB_PUSH" | "EMAIL", boolean>> = {}) {
  const user = await createUser(db.prisma, { email: `u-${randomUUID()}@gmail.test` });
  for (const [channel, enabled] of Object.entries(channels)) {
    await db.prisma.notificationPreference.createMany({
      data: ["DROP_REMINDER", "ROLE_EVENTS"].map((eventGroup) => ({
        userId: user.id,
        eventGroup,
        channel,
        enabled,
      })),
    });
  }
  return user;
}

async function addDevice(userId: string): Promise<string> {
  const endpoint = `https://web.push.apple.com/${randomUUID()}`;
  await db.prisma.pushSubscription.create({
    data: { userId, endpoint, p256dh: "p", authSecret: "a" },
  });
  return endpoint;
}

async function emit(
  recipientIds: string[],
  eventGroup: NotificationEventGroup = "DROP_REMINDER",
): Promise<string> {
  const sessionId = randomUUID();
  const event = buildNotifyEvent({
    aggregateType: "DROP_SESSION",
    aggregateId: sessionId,
    dedupeKey: `it:${sessionId}`,
    type: "DROP_REMINDER_15M",
    eventGroup,
    recipientIds,
    title: "Phiên ghép đội bắt đầu sau 15 phút",
    linkPath: "/drop",
  });
  return (await db.prisma.$transaction((tx) => enqueueEvent(tx, event))).id;
}

/** Mỗi lượt lùi xa hơn một giờ để sự kiện đang chờ thử lại đến hạn. */
async function poll(options: { withPush?: boolean } = {}): Promise<void> {
  clockOffsetMs += HOUR_MS;
  const offset = clockOffsetMs;
  const logger = { info: () => {}, error: logError };
  const handlers = notifyHandlers({
    prisma: db.prisma,
    mailer: {
      send: ({ to }) => {
        if (failMail.has(to)) return Promise.reject(new Error("SMTP từ chối"));
        mailed.push(to);
        return Promise.resolve();
      },
      close: () => Promise.resolve(),
    },
    push: options.withPush === false ? undefined : send,
    webOrigin: "https://nexus.test",
    logger,
  });
  await outboxPoll(db.prisma, handlers, {
    logger,
    clock: () => new Date(Date.now() + offset),
  }).run();
}

const statusOf = async (id: string) =>
  (await db.prisma.outboxEvent.findUniqueOrThrow({ where: { id } })).status;
const channelsOf = async (outboxEventId: string, userId: string) =>
  (
    await db.prisma.notification.findMany({
      where: { outboxEventId, userId },
      orderBy: { channel: "asc" },
    })
  ).map((row) => row.channel);

describe("Web Push và email dự phòng", () => {
  it("nhận được push thì không gửi email; gửi tới mọi thiết bị", async () => {
    const user = await newUser({ WEB_PUSH: true });
    const devices = [await addDevice(user.id), await addDevice(user.id)];
    const eventId = await emit([user.id]);

    await poll();

    expect(pushed.map((p) => p.endpoint).sort()).toEqual(devices.sort());
    expect(pushed[0]?.message).toEqual({
      title: "Phiên ghép đội bắt đầu sau 15 phút",
      body: null,
      linkPath: "/drop",
      tag: eventId,
    });
    expect(mailed).toEqual([]);
    expect(await channelsOf(eventId, user.id)).toEqual(["IN_APP", "WEB_PUSH"]);
    expect(await statusOf(eventId)).toBe("DONE");
  });

  it("bật Web Push nhưng chưa có thiết bị thì gửi email", async () => {
    const user = await newUser({ WEB_PUSH: true });
    const eventId = await emit([user.id]);

    await poll();

    expect(mailed).toEqual([user.email]);
    expect(await channelsOf(eventId, user.id)).toEqual(["EMAIL", "IN_APP"]);
  });

  it("có thiết bị nhưng chưa bật Web Push thì chỉ gửi email", async () => {
    const user = await newUser();
    await addDevice(user.id);
    await emit([user.id]);

    await poll();

    expect(pushed).toEqual([]);
    expect(mailed).toEqual([user.email]);
  });

  it("máy chủ chưa đặt khóa VAPID thì gửi email", async () => {
    const user = await newUser({ WEB_PUSH: true });
    await addDevice(user.id);
    await emit([user.id]);

    await poll({ withPush: false });

    expect(pushed).toEqual([]);
    expect(mailed).toEqual([user.email]);
  });

  it("thiết bị hết hiệu lực thì xóa đăng ký và gửi email", async () => {
    const user = await newUser({ WEB_PUSH: true });
    const endpoint = await addDevice(user.id);
    results.set(endpoint, "GONE");
    await emit([user.id]);

    await poll();

    expect(mailed).toEqual([user.email]);
    expect(await db.prisma.pushSubscription.count({ where: { userId: user.id } })).toBe(0);
  });

  it("một thiết bị hỏng, một thiết bị nhận được thì vẫn không gửi email", async () => {
    const user = await newUser({ WEB_PUSH: true });
    results.set(await addDevice(user.id), "REJECTED");
    await addDevice(user.id);
    const eventId = await emit([user.id]);

    await poll();

    expect(mailed).toEqual([]);
    expect(await statusOf(eventId)).toBe("DONE");
    expect(logError).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logError.mock.calls)).not.toContain("web.push.apple.com");
  });

  it("push lỗi tạm thời thì gửi email ngay, không thử push lại", async () => {
    const user = await newUser({ WEB_PUSH: true });
    results.set(await addDevice(user.id), "UNAVAILABLE");
    const eventId = await emit([user.id]);

    await poll();
    await poll();

    expect(pushed).toHaveLength(1);
    expect(mailed).toEqual([user.email]);
    expect(await statusOf(eventId)).toBe("DONE");
  });

  it("đã tắt email thì thử lại push, không gửi email trái ý người dùng", async () => {
    const user = await newUser({ WEB_PUSH: true, EMAIL: false });
    const endpoint = await addDevice(user.id);
    results.set(endpoint, "UNAVAILABLE");
    const eventId = await emit([user.id]);

    await poll();
    expect(await statusOf(eventId)).toBe("PENDING");
    results.clear();
    await poll();

    expect(pushed).toHaveLength(2);
    expect(mailed).toEqual([]);
    expect(await channelsOf(eventId, user.id)).toEqual(["IN_APP", "WEB_PUSH"]);
    expect(await statusOf(eventId)).toBe("DONE");
  });

  it("xử lý lại vì người khác lỗi email thì không báo lần hai cho người đã nhận", async () => {
    const [byPush, byFallback, failing] = [
      await newUser({ WEB_PUSH: true }),
      await newUser({ WEB_PUSH: true }),
      await newUser(),
    ];
    await addDevice(byPush.id);
    results.set(await addDevice(byFallback.id), "UNAVAILABLE");
    failMail.add(failing.email);
    const eventId = await emit([byPush.id, byFallback.id, failing.id]);

    await poll();
    failMail.clear();
    results.clear();
    await poll();

    expect(pushed).toHaveLength(2);
    expect(mailed).toEqual([byFallback.email, failing.email]);
    expect(await statusOf(eventId)).toBe("DONE");
  });

  it("sinh viên không nhận push cho ROLE_EVENTS dù đã bật (N12)", async () => {
    const user = await newUser({ WEB_PUSH: true });
    await addDevice(user.id);
    const eventId = await emit([user.id], "ROLE_EVENTS");

    await poll();

    expect(pushed).toEqual([]);
    expect(await channelsOf(eventId, user.id)).toEqual(["IN_APP"]);
  });
});
