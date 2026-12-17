import type { OutboxEventModel as OutboxEvent, PrismaClient } from "@ud-nexus/db";
import type { Mailer, SendMailInput } from "@ud-nexus/mailer";
import { describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";

import type { Logger } from "../logger";

import { ReconciliationRequiredError } from "../outbox/poll";
import { createNotifyConsumer, notifyHandlers } from "./notify";

const USER_A = "0194f000-0000-7000-8000-00000000000a";
const USER_B = "0194f000-0000-7000-8000-00000000000b";
const EVENT_ID = "0194f000-0000-7000-8000-0000000000e1";

interface Row {
  userId: string;
  outboxEventId: string;
  channel: string;
  title: string;
  linkPath: string | null;
}

interface FakeOptions {
  users?: { id: string; email: string; systemRole: string }[];
  organizerUserIds?: string[];
  preferences?: { userId: string; channel: string; enabled: boolean }[];
  failEmailFor?: string[];
  /** Ghi dòng EMAIL lỗi, mô phỏng CSDL ngắt ngay sau khi SMTP đã nhận thư. */
  emailRecordFailures?: number;
}

/** Giả lập đủ phần Prisma mà hàm xử lý dùng, kể cả ràng buộc UNIQUE (sự kiện, người nhận, kênh). */
function setup(options: FakeOptions = {}) {
  let failures = options.emailRecordFailures ?? 0;
  const rows: Row[] = [];
  const sent: SendMailInput[] = [];
  const users = options.users ?? [
    { id: USER_A, email: "a@gmail.com", systemRole: "STUDENT" },
    { id: USER_B, email: "b@gmail.com", systemRole: "STUDENT" },
  ];
  const findUsers = vi.fn(({ where }: { where: { id: { in: string[] } } }) =>
    Promise.resolve(users.filter((user) => where.id.in.includes(user.id))),
  );
  const prisma = {
    user: { findMany: findUsers },
    organizerMember: {
      findMany: vi.fn(({ where }: { where: { userId: { in: string[] } } }) =>
        Promise.resolve(
          (options.organizerUserIds ?? [])
            .filter((userId) => where.userId.in.includes(userId))
            .map((userId) => ({ userId })),
        ),
      ),
    },
    notificationPreference: {
      findMany: vi.fn(({ where }: { where: { userId: { in: string[] } } }) =>
        Promise.resolve(
          (options.preferences ?? []).filter((row) => where.userId.in.includes(row.userId)),
        ),
      ),
    },
    notification: {
      createMany: vi.fn(({ data }: { data: Row[] }) => {
        if (failures > 0 && data.some((row) => row.channel === "EMAIL")) {
          failures--;
          return Promise.reject(new Error("DB down"));
        }
        let count = 0;
        for (const row of data) {
          const exists = rows.some(
            (r) =>
              r.userId === row.userId &&
              r.outboxEventId === row.outboxEventId &&
              r.channel === row.channel,
          );
          if (!exists) {
            rows.push(row);
            count++;
          }
        }
        return Promise.resolve({ count });
      }),
      findFirst: vi.fn(
        ({ where }: { where: { outboxEventId: string; userId: string; channel: string } }) =>
          Promise.resolve(
            rows.find(
              (r) =>
                r.outboxEventId === where.outboxEventId &&
                r.userId === where.userId &&
                r.channel === where.channel,
            ) ?? null,
          ),
      ),
    },
  } as unknown as PrismaClient;
  const send = vi.fn((input: SendMailInput) => {
    if (options.failEmailFor?.includes(input.to))
      return Promise.reject(
        Object.assign(new Error("Rejected " + input.to), {
          rejected: [input.to],
          rejectedErrors: [{ recipient: input.to }],
        }),
      );
    sent.push(input);
    return Promise.resolve();
  });
  const mailer: Mailer = { send, close: () => Promise.resolve() };
  const logError = vi.fn();
  const logger: Logger = { info: vi.fn(), error: logError };
  const consume = createNotifyConsumer({
    prisma,
    mailer,
    webOrigin: "https://nexus.udn.vn",
    logger,
  });
  return { rows, sent, send, consume, logError, findUsers, prisma };
}

function event(payload: Record<string, unknown> = {}): OutboxEvent {
  return {
    id: EVENT_ID,
    eventType: "NOTIFY",
    payload: {
      type: "DROP_REMINDER_15M",
      eventGroup: "DROP_REMINDER",
      recipientIds: [USER_A, USER_B],
      title: "Phiên ghép đội bắt đầu sau 15 phút",
      body: "Vào phòng chờ.",
      linkPath: "/drop",
      ...payload,
    },
  } as unknown as OutboxEvent;
}

describe("createNotifyConsumer", () => {
  it("lưu thông báo trong ứng dụng và gửi email cho mọi người nhận theo mặc định", async () => {
    const { rows, sent, consume } = setup();

    await consume(event());

    expect(rows.filter((r) => r.channel === "IN_APP").map((r) => r.userId)).toEqual([
      USER_A,
      USER_B,
    ]);
    expect(rows.filter((r) => r.channel === "EMAIL")).toHaveLength(2);
    expect(sent.map((m) => m.to)).toEqual(["a@gmail.com", "b@gmail.com"]);
    expect(sent[0]?.text).toContain("https://nexus.udn.vn/drop");
  });

  it("chỉ lưu trong ứng dụng khi người dùng tắt email của nhóm đó", async () => {
    const { rows, sent, consume } = setup({
      preferences: [{ userId: USER_A, channel: "EMAIL", enabled: false }],
    });

    await consume(event({ recipientIds: [USER_A] }));

    expect(rows.map((r) => r.channel)).toEqual(["IN_APP"]);
    expect(sent).toHaveLength(0);
  });

  it("vẫn lưu trong ứng dụng khi dòng tùy chọn ghi tắt IN_APP", async () => {
    const { rows, consume } = setup({
      preferences: [
        { userId: USER_A, channel: "IN_APP", enabled: false },
        { userId: USER_A, channel: "EMAIL", enabled: false },
      ],
    });

    await consume(event({ recipientIds: [USER_A] }));

    expect(rows.map((r) => r.channel)).toEqual(["IN_APP"]);
  });

  it("không tạo thông báo hay thư trùng khi xử lý lại cùng sự kiện", async () => {
    const { rows, sent, consume } = setup();

    await consume(event());
    await consume(event());

    expect(rows).toHaveLength(4);
    expect(sent).toHaveLength(2);
  });

  it("không gửi Web Push hay Zalo dù người dùng bật: Worker chưa có kênh đó", async () => {
    const { rows, sent, consume } = setup({
      preferences: [
        { userId: USER_A, channel: "WEB_PUSH", enabled: true },
        { userId: USER_A, channel: "ZALO", enabled: true },
      ],
    });

    await consume(event({ recipientIds: [USER_A] }));

    expect(rows.map((r) => r.channel).sort()).toEqual(["EMAIL", "IN_APP"]);
    expect(sent).toHaveLength(1);
  });

  it("gửi lỗi thì ném lỗi để Outbox thử lại, giữ thông báo trong ứng dụng và không ghi email là đã gửi", async () => {
    const { rows, sent, consume, logError } = setup({ failEmailFor: ["a@gmail.com"] });

    await expect(consume(event())).rejects.toThrow("Không gửi được 1 email");

    // Người B vẫn nhận thư, người A chờ lần thử lại.
    expect(sent.map((m) => m.to)).toEqual(["b@gmail.com"]);
    expect(rows.filter((r) => r.channel === "EMAIL").map((r) => r.userId)).toEqual([USER_B]);
    expect(rows.filter((r) => r.channel === "IN_APP")).toHaveLength(2);
    expect(logError).toHaveBeenCalledTimes(1);
  });

  it("lần thử lại chỉ gửi cho người còn thiếu", async () => {
    const fail = ["a@gmail.com"];
    const { sent, consume } = setup({ failEmailFor: fail });
    await expect(consume(event())).rejects.toThrow();

    fail.length = 0;
    await consume(event());

    expect(sent.map((m) => m.to)).toEqual(["b@gmail.com", "a@gmail.com"]);
  });

  it("chỉ ghi dòng EMAIL sau khi SMTP đã nhận thư", async () => {
    const { rows, send, consume } = setup();
    const emailRowsAtSend: number[] = [];
    send.mockImplementation(() => {
      emailRowsAtSend.push(rows.filter((r) => r.channel === "EMAIL").length);
      return Promise.resolve();
    });

    await consume(event({ recipientIds: [USER_A] }));

    expect(emailRowsAtSend).toEqual([0]);
    expect(rows.filter((r) => r.channel === "EMAIL")).toHaveLength(1);
  });

  it("ghi lại EMAIL của A khi DB lỗi tạm thời, chỉ gửi lại B khi SMTP từ chối B", async () => {
    const options = { emailRecordFailures: 1, failEmailFor: ["b@gmail.com"] };
    const { sent, consume, rows } = setup(options);
    await expect(consume(event())).rejects.toThrow("Không gửi được 1 email");
    expect(rows.filter((r) => r.channel === "EMAIL").map((r) => r.userId)).toEqual([USER_A]);
    options.failEmailFor = [];
    await consume(event());
    expect(sent.map((mail) => mail.to)).toEqual(["a@gmail.com", "b@gmail.com"]);
    expect(rows.filter((r) => r.channel === "EMAIL")).toHaveLength(2);
  });

  it("chỉ truyền ID của A qua refs khi cần đối soát và vẫn gửi, ghi nhận B", async () => {
    const { sent, consume, rows, logError } = setup({ emailRecordFailures: 3 });
    await expect(consume(event())).rejects.toBeInstanceOf(ReconciliationRequiredError);
    expect(sent.map((mail) => mail.to)).toEqual(["a@gmail.com", "b@gmail.com"]);
    expect(rows.filter((r) => r.channel === "EMAIL").map((r) => r.userId)).toEqual([USER_B]);
    expect(logError.mock.calls).toEqual([
      [
        "[worker] RECONCILIATION_REQUIRED",
        undefined,
        { refs: { outboxEvent: EVENT_ID, user: USER_A } },
      ],
    ]);
  });

  it("chỉ truyền ID qua refs khi không đọc được trạng thái B sau lỗi ghi của A", async () => {
    const { consume, prisma, logError, sent } = setup({ emailRecordFailures: 3 });
    vi.spyOn(prisma.notification, "findFirst")
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error(`DB error: ${USER_B}`));

    await expect(consume(event())).rejects.toBeInstanceOf(ReconciliationRequiredError);
    expect(sent.map((mail) => mail.to)).toEqual(["a@gmail.com"]);
    expect(logError.mock.calls).toEqual([
      [
        "[worker] RECONCILIATION_REQUIRED",
        undefined,
        { refs: { outboxEvent: EVENT_ID, user: USER_A } },
      ],
      [
        "[worker] EMAIL_STATUS_UNKNOWN",
        undefined,
        { refs: { outboxEvent: EVENT_ID, user: USER_B } },
      ],
    ]);
  });

  it("không tự gửi lại A cần đối soát dù SMTP từ chối B", async () => {
    const { consume, send } = setup({ emailRecordFailures: 3, failEmailFor: ["b@gmail.com"] });
    await expect(consume(event())).rejects.toBeInstanceOf(ReconciliationRequiredError);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("nhóm sinh viên thường không chỉnh được ở API-75 chỉ báo trong ứng dụng, nhưng sinh viên là BTC CLB vẫn nhận email ROLE_EVENTS", async () => {
    const { rows, sent, consume } = setup({
      users: [
        { id: USER_A, email: "a@gmail.com", systemRole: "STUDENT" },
        { id: USER_B, email: "b@gmail.com", systemRole: "STUDENT" },
      ],
      organizerUserIds: [USER_B],
    });

    await consume({
      ...event({ eventGroup: "ROLE_EVENTS", type: "ORGANIZER_UNIT_UPDATED" }),
      aggregateType: "ORGANIZER_UNIT",
      aggregateId: EVENT_ID,
    });

    expect(rows.filter((r) => r.channel === "IN_APP")).toHaveLength(2);
    expect(sent.map((m) => m.to)).toEqual(["b@gmail.com"]);
  });

  it.each(["TEAM", "FEED_CONNECTION"])(
    "quyền BTC không bật email cho %s",
    async (aggregateType) => {
      const { rows, sent, consume } = setup({ organizerUserIds: [USER_B] });
      await consume({ ...event({ eventGroup: "ROLE_EVENTS" }), aggregateType });
      expect(rows.map((row) => row.channel)).toEqual(["IN_APP", "IN_APP"]);
      expect(sent).toHaveLength(0);
    },
  );

  it("không ghi địa chỉ email vào thông điệp lỗi", async () => {
    const { consume, logError } = setup({ failEmailFor: ["a@gmail.com"] });

    await expect(consume(event())).rejects.not.toThrow(/gmail/);
    expect(logError.mock.calls).toEqual([
      ["[worker] Không gửi được email", undefined, { refs: { outboxEvent: EVENT_ID } }],
    ]);
  });

  it("bỏ qua người nhận không còn tồn tại và không làm gì khi không còn ai", async () => {
    const { rows, sent, consume } = setup({ users: [] });

    await consume(event());

    expect(rows).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("ném ZodError khi dữ liệu sự kiện sai để Outbox đóng sự kiện thay vì thử lại", async () => {
    const { consume, findUsers } = setup();

    await expect(consume(event({ eventGroup: "MARKETING" }))).rejects.toBeInstanceOf(ZodError);
    expect(findUsers).not.toHaveBeenCalled();
  });
});

describe("notifyHandlers", () => {
  it("đăng ký hàm xử lý cho loại sự kiện NOTIFY", () => {
    const { prisma } = setup();
    const handlers = notifyHandlers({
      prisma,
      mailer: { send: vi.fn(), close: vi.fn() },
      webOrigin: "https://nexus.udn.vn",
      logger: { info: vi.fn(), error: vi.fn() },
    });

    expect([...handlers.keys()]).toEqual(["NOTIFY"]);
  });
});
