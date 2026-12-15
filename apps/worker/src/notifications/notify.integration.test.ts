// T-044 trên PostgreSQL + Mailpit thật: Outbox → hàm xử lý NOTIFY → notifications và email.
import { randomUUID } from "node:crypto";

import { buildNotifyEvent } from "@ud-nexus/core";
import { enqueueEvent, type PrismaClient } from "@ud-nexus/db";
import { createTestDatabase, type TestDatabase } from "@ud-nexus/db/testing";
import { createUser } from "@ud-nexus/db/testing/factories";
import { createSmtpMailer, readSmtpConfig, type Mailer } from "@ud-nexus/mailer";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Logger } from "../logger";
import { outboxPoll } from "../outbox/poll";

import { notifyHandlers } from "./notify";

const WEB_ORIGIN = "https://nexus.test";
const silentLogger: Logger = { info: () => {}, error: () => {} };
let db: TestDatabase;
let smtp: Mailer;
let mailpitApi: string;

function mailpitBaseUrl(): string {
  const explicit = process.env.MAILPIT_API_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  return `http://localhost:${process.env.MAILPIT_UI_PORT?.trim() || "8025"}`;
}

interface MailpitMessage {
  Subject: string;
  Snippet: string;
  ID: string;
}

async function mailsTo(address: string): Promise<MailpitMessage[]> {
  const url = `${mailpitApi}/api/v1/search?query=${encodeURIComponent(`to:${address}`)}`;
  const response = await fetch(url);
  expect(response.ok).toBe(true);
  const body = (await response.json()) as { messages: MailpitMessage[] };
  return body.messages;
}

async function mailText(id: string): Promise<string> {
  const response = await fetch(`${mailpitApi}/api/v1/message/${id}`);
  return ((await response.json()) as { Text: string }).Text;
}

beforeAll(async () => {
  db = await createTestDatabase("it_t044w");
  smtp = createSmtpMailer(readSmtpConfig(process.env));
  mailpitApi = mailpitBaseUrl();
}, 120_000);

afterAll(async () => {
  await smtp?.close();
  await db?.drop();
});

async function newUser() {
  // Địa chỉ riêng mỗi test để tìm thư trong Mailpit không lẫn nhau.
  return createUser(db.prisma, { email: `u-${randomUUID()}@gmail.test` });
}

async function emit(
  recipientIds: string[],
  overrides: Record<string, unknown> = {},
): Promise<string> {
  const sessionId = randomUUID();
  const notify = buildNotifyEvent({
    aggregateType: "DROP_SESSION",
    aggregateId: sessionId,
    dedupeKey: `it:${sessionId}`,
    type: "DROP_REMINDER_15M",
    eventGroup: "DROP_REMINDER",
    recipientIds,
    title: "Phiên ghép đội bắt đầu sau 15 phút",
    body: "Vào phòng chờ để không lỡ phiên.",
    linkPath: "/drop",
    ...overrides,
  });
  const { id } = await db.prisma.$transaction((tx) => enqueueEvent(tx, notify));
  return id;
}

function poller(mailer: Mailer = smtp, prisma: PrismaClient = db.prisma) {
  const handlers = notifyHandlers({ prisma, mailer, webOrigin: WEB_ORIGIN, logger: silentLogger });
  return outboxPoll(prisma, handlers, {
    logger: silentLogger,
    clock: () => new Date(Date.now() + 60_000),
  });
}

const outboxOf = (id: string) => db.prisma.outboxEvent.findUniqueOrThrow({ where: { id } });
const rowsOf = (id: string) =>
  db.prisma.notification.findMany({
    where: { outboxEventId: id },
    orderBy: [{ userId: "asc" }, { channel: "asc" }],
  });

describe("NOTIFY qua Outbox", () => {
  it("lưu thông báo trong ứng dụng và gửi email có liên kết tuyệt đối vào Mailpit", async () => {
    const user = await newUser();
    const eventId = await emit([user.id]);

    await poller().run();

    expect(await outboxOf(eventId)).toMatchObject({ status: "DONE", lastError: null });
    const rows = await rowsOf(eventId);
    expect(rows.map((r) => r.channel)).toEqual(["EMAIL", "IN_APP"]);
    expect(rows[1]).toMatchObject({
      userId: user.id,
      eventType: "DROP_REMINDER_15M",
      title: "Phiên ghép đội bắt đầu sau 15 phút",
      body: "Vào phòng chờ để không lỡ phiên.",
      linkPath: "/drop",
      readAt: null,
    });
    const mails = await mailsTo(user.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.Subject).toBe("[UD_NEXUS] Phiên ghép đội bắt đầu sau 15 phút");
    expect(await mailText(mails[0]?.ID ?? "")).toContain(`${WEB_ORIGIN}/drop`);
  });

  it("người dùng tắt email của nhóm thì chỉ có thông báo trong ứng dụng, không có thư", async () => {
    const user = await newUser();
    await db.prisma.notificationPreference.create({
      data: { userId: user.id, eventGroup: "DROP_REMINDER", channel: "EMAIL", enabled: false },
    });
    const eventId = await emit([user.id]);

    await poller().run();

    expect((await rowsOf(eventId)).map((r) => r.channel)).toEqual(["IN_APP"]);
    expect(await mailsTo(user.email)).toHaveLength(0);
  });

  it("tắt email ở nhóm khác không ảnh hưởng nhóm đang phát", async () => {
    const user = await newUser();
    await db.prisma.notificationPreference.create({
      data: { userId: user.id, eventGroup: "RESULTS", channel: "EMAIL", enabled: false },
    });
    const eventId = await emit([user.id]);

    await poller().run();

    expect((await rowsOf(eventId)).map((r) => r.channel)).toEqual(["EMAIL", "IN_APP"]);
    expect(await mailsTo(user.email)).toHaveLength(1);
  });

  it("xử lý lại sự kiện đã xong không tạo thêm thông báo hay thư", async () => {
    const user = await newUser();
    const eventId = await emit([user.id]);
    await poller().run();

    // Mô phỏng giao lại (lease hết hạn, hoặc kéo lại thủ công): cùng sự kiện, trạng thái về PENDING.
    await db.prisma.outboxEvent.update({
      where: { id: eventId },
      data: { status: "PENDING", attempts: 0, processedAt: null },
    });
    await poller().run();

    expect(await outboxOf(eventId)).toMatchObject({ status: "DONE" });
    expect(await rowsOf(eventId)).toHaveLength(2);
    expect(await mailsTo(user.email)).toHaveLength(1);
  });

  it("phát hai lần cùng khóa chống trùng chỉ tạo một sự kiện Outbox", async () => {
    const user = await newUser();
    const notify = buildNotifyEvent({
      aggregateType: "ROUND",
      aggregateId: randomUUID(),
      dedupeKey: `it:${randomUUID()}`,
      type: "DEADLINE_24H",
      eventGroup: "DEADLINE",
      recipientIds: [user.id],
      title: "Còn 24 giờ tới hạn nộp",
    });

    const first = await db.prisma.$transaction((tx) => enqueueEvent(tx, notify));
    const second = await db.prisma.$transaction((tx) => enqueueEvent(tx, notify));

    expect(second.id).toBe(first.id);
  });

  it("SMTP lỗi thì thử lại sau, giữ một thông báo trong ứng dụng và gửi đúng một thư", async () => {
    const user = await newUser();
    const eventId = await emit([user.id]);
    const down: Mailer = {
      send: vi.fn(() => Promise.reject(new Error("SMTP down"))),
      close: () => Promise.resolve(),
    };

    await poller(down).run();

    expect(await outboxOf(eventId)).toMatchObject({
      status: "PENDING",
      attempts: 1,
      lastError: "DELIVERY_FAILED",
    });
    expect((await rowsOf(eventId)).map((r) => r.channel)).toEqual(["IN_APP"]);
    expect(await mailsTo(user.email)).toHaveLength(0);

    // Backoff 1 giây (clock của poller đã cộng 60 giây nên đến hạn ngay).
    await db.prisma.outboxEvent.update({
      where: { id: eventId },
      data: { availableAt: new Date() },
    });
    await poller().run();

    expect(await outboxOf(eventId)).toMatchObject({ status: "DONE", attempts: 2 });
    expect((await rowsOf(eventId)).map((r) => r.channel)).toEqual(["EMAIL", "IN_APP"]);
    expect(await mailsTo(user.email)).toHaveLength(1);
  });

  it("một người nhận lỗi email không chặn người còn lại; lần thử lại chỉ gửi cho người lỗi", async () => {
    const [ok, bad] = [await newUser(), await newUser()];
    const eventId = await emit([ok.id, bad.id]);
    const flaky: Mailer = {
      send: (input) =>
        input.to === bad.email ? Promise.reject(new Error("mailbox full")) : smtp.send(input),
      close: () => Promise.resolve(),
    };

    await poller(flaky).run();
    expect(await mailsTo(ok.email)).toHaveLength(1);
    expect(await mailsTo(bad.email)).toHaveLength(0);

    await db.prisma.outboxEvent.update({
      where: { id: eventId },
      data: { availableAt: new Date() },
    });
    await poller().run();

    expect(await mailsTo(ok.email)).toHaveLength(1);
    expect(await mailsTo(bad.email)).toHaveLength(1);
    expect(await rowsOf(eventId)).toHaveLength(4);
  });

  it("bỏ qua người nhận đã bị xóa mà vẫn gửi cho người còn lại", async () => {
    const [stay, gone] = [await newUser(), await newUser()];
    const eventId = await emit([stay.id, gone.id]);
    await db.prisma.user.delete({ where: { id: gone.id } });

    await poller().run();

    expect(await outboxOf(eventId)).toMatchObject({ status: "DONE" });
    expect((await rowsOf(eventId)).map((r) => r.userId)).toEqual([stay.id, stay.id].sort());
  });

  it("dữ liệu sự kiện sai thì đóng FAILED ngay, không tạo thông báo", async () => {
    const user = await newUser();
    const eventId = await emit([user.id]);
    await db.prisma.outboxEvent.update({
      where: { id: eventId },
      data: { payload: { type: "bad", recipientIds: [user.id] } },
    });

    await poller().run();

    expect(await outboxOf(eventId)).toMatchObject({
      status: "FAILED",
      lastError: "INVALID_PAYLOAD",
    });
    expect(await rowsOf(eventId)).toHaveLength(0);
  });
});
