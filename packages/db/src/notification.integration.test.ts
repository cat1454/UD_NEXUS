// T-044: kiểm bảng notifications và notification_preferences khớp Tab 3 trên PostgreSQL thật.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createTestDatabase, type TestDatabase } from "./testing";
import { createUser } from "./testing/factories";

const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("it_t044");
}, 120_000);

afterAll(async () => {
  await db?.drop();
});

function notification(userId: string, overrides: Record<string, unknown> = {}) {
  return {
    userId,
    eventType: "DROP_REMINDER_15M",
    channel: "IN_APP",
    title: "Phiên ghép đội sắp bắt đầu",
    ...overrides,
  };
}

async function outboxEvent() {
  return db.prisma.outboxEvent.create({
    data: {
      aggregateType: "DROP_SESSION",
      aggregateId: "0194f000-0000-7000-8000-0000000000c1",
      eventType: "NOTIFY",
      payload: {},
      idempotencyKey: `it-${Math.random()}`,
    },
  });
}

describe("notifications", () => {
  it("sinh id UUIDv7, created_at mặc định và read_at rỗng", async () => {
    const user = await createUser(db.prisma);

    const row = await db.prisma.notification.create({ data: notification(user.id) });

    expect(row.id).toMatch(UUID_V7);
    expect(row.readAt).toBeNull();
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.outboxEventId).toBeNull();
  });

  it("từ chối kênh ngoài IN_APP, EMAIL, WEB_PUSH, ZALO", async () => {
    const user = await createUser(db.prisma);

    await expect(
      db.prisma.notification.create({ data: notification(user.id, { channel: "SMS" }) }),
    ).rejects.toThrow();
    for (const channel of ["IN_APP", "EMAIL", "WEB_PUSH", "ZALO"]) {
      await expect(
        db.prisma.notification.create({ data: notification(user.id, { channel }) }),
      ).resolves.toMatchObject({ channel });
    }
  });

  it("từ chối cùng (outbox_event_id, user_id, channel) nhưng cho phép khác kênh hoặc người nhận", async () => {
    const [a, b, event] = [
      await createUser(db.prisma),
      await createUser(db.prisma),
      await outboxEvent(),
    ];
    const base = { outboxEventId: event.id };
    await db.prisma.notification.create({ data: notification(a.id, base) });

    await expect(
      db.prisma.notification.create({ data: notification(a.id, base) }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      db.prisma.notification.create({ data: notification(a.id, { ...base, channel: "EMAIL" }) }),
    ).resolves.toBeDefined();
    await expect(
      db.prisma.notification.create({ data: notification(b.id, base) }),
    ).resolves.toBeDefined();
  });

  it("cho phép nhiều thông báo không gắn sự kiện Outbox", async () => {
    const user = await createUser(db.prisma);

    await db.prisma.notification.create({ data: notification(user.id) });
    await expect(
      db.prisma.notification.create({ data: notification(user.id) }),
    ).resolves.toBeDefined();
  });

  it("giữ thông báo và đặt outbox_event_id về NULL khi xóa sự kiện (SET NULL)", async () => {
    const user = await createUser(db.prisma);
    const event = await outboxEvent();
    const row = await db.prisma.notification.create({
      data: notification(user.id, { outboxEventId: event.id }),
    });

    await db.prisma.outboxEvent.delete({ where: { id: event.id } });

    await expect(
      db.prisma.notification.findUnique({ where: { id: row.id } }),
    ).resolves.toMatchObject({
      outboxEventId: null,
    });
  });

  it("xóa thông báo cùng tài khoản (CASCADE)", async () => {
    const user = await createUser(db.prisma);
    const row = await db.prisma.notification.create({ data: notification(user.id) });

    await db.prisma.user.delete({ where: { id: user.id } });

    await expect(db.prisma.notification.findUnique({ where: { id: row.id } })).resolves.toBeNull();
  });

  it("có chỉ mục idx_notifications_unread cho IN_APP chưa đọc và chỉ mục phân trang theo kênh", async () => {
    const rows = await db.prisma.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
      `SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = $1 AND indexname IN ('idx_notifications_unread', 'idx_notifications_user_channel_created') ORDER BY indexname`,
      db.schemaName,
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]?.indexname).toBe("idx_notifications_unread");
    expect(rows[0]?.indexdef).toMatch(
      /\(user_id, created_at DESC\) WHERE \(\(read_at IS NULL\) AND \(\(channel\)::text = 'IN_APP'::text\)\)/,
    );
    expect(rows[1]?.indexname).toBe("idx_notifications_user_channel_created");
    expect(rows[1]?.indexdef).toMatch(/\(user_id, channel, created_at DESC, id DESC\)/);
  });
});

describe("notification_preferences", () => {
  it("dùng khóa chính (user_id, event_group, channel) và enabled mặc định TRUE", async () => {
    const user = await createUser(db.prisma);
    const key = { userId: user.id, eventGroup: "DEADLINE", channel: "EMAIL" };

    const row = await db.prisma.notificationPreference.create({ data: key });

    expect(row.enabled).toBe(true);
    await expect(db.prisma.notificationPreference.create({ data: key })).rejects.toMatchObject({
      code: "P2002",
    });
  });

  it("từ chối nhóm sự kiện và kênh ngoài danh mục", async () => {
    const user = await createUser(db.prisma);

    await expect(
      db.prisma.notificationPreference.create({
        data: { userId: user.id, eventGroup: "MARKETING", channel: "EMAIL" },
      }),
    ).rejects.toThrow();
    await expect(
      db.prisma.notificationPreference.create({
        data: { userId: user.id, eventGroup: "DEADLINE", channel: "SMS" },
      }),
    ).rejects.toThrow();
  });

  it("nhận đủ 5 nhóm sự kiện", async () => {
    const user = await createUser(db.prisma);
    const groups = ["DROP_REMINDER", "REVEAL_ACCEPTED", "DEADLINE", "RESULTS", "ROLE_EVENTS"];

    const { count } = await db.prisma.notificationPreference.createMany({
      data: groups.map((eventGroup) => ({ userId: user.id, eventGroup, channel: "IN_APP" })),
    });

    expect(count).toBe(groups.length);
  });

  it("xóa tùy chọn cùng tài khoản (CASCADE)", async () => {
    const user = await createUser(db.prisma);
    await db.prisma.notificationPreference.create({
      data: { userId: user.id, eventGroup: "RESULTS", channel: "EMAIL", enabled: false },
    });

    await db.prisma.user.delete({ where: { id: user.id } });

    await expect(
      db.prisma.notificationPreference.count({ where: { userId: user.id } }),
    ).resolves.toBe(0);
  });
});
