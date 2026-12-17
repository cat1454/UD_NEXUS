import { describe, expect, it } from "vitest";
import { ZodError } from "zod";

import { NOTIFY_EVENT_TYPE, NOTIFY_MAX_RECIPIENTS, buildNotifyEvent } from "./event";

const USER_A = "0194f000-0000-7000-8000-00000000000a";
const USER_B = "0194f000-0000-7000-8000-00000000000b";
const SESSION = "0194f000-0000-7000-8000-0000000000c1";

function valid(overrides: Record<string, unknown> = {}) {
  return {
    aggregateType: "DROP_SESSION",
    aggregateId: SESSION,
    dedupeKey: `drop-15m:${SESSION}`,
    type: "DROP_REMINDER_15M",
    eventGroup: "DROP_REMINDER",
    recipientIds: [USER_A, USER_B],
    title: "Phiên ghép đội bắt đầu sau 15 phút",
    body: "Vào phòng chờ để không lỡ phiên.",
    linkPath: "/drop",
    ...overrides,
  } as Parameters<typeof buildNotifyEvent>[0];
}

describe("buildNotifyEvent", () => {
  it("dựng sự kiện NOTIFY với khóa chống trùng có tiền tố", () => {
    const event = buildNotifyEvent(valid());

    expect(event).toEqual({
      aggregateType: "DROP_SESSION",
      aggregateId: SESSION,
      eventType: NOTIFY_EVENT_TYPE,
      idempotencyKey: `notify:drop-15m:${SESSION}`,
      payload: {
        type: "DROP_REMINDER_15M",
        eventGroup: "DROP_REMINDER",
        recipientIds: [USER_A, USER_B],
        title: "Phiên ghép đội bắt đầu sau 15 phút",
        body: "Vào phòng chờ để không lỡ phiên.",
        linkPath: "/drop",
      },
    });
  });

  it("cho phép bỏ body và linkPath", () => {
    const { body: _body, linkPath: _link, ...rest } = valid();
    expect(buildNotifyEvent(rest).payload).not.toHaveProperty("body");
  });

  it.each([
    ["nhóm sự kiện lạ", { eventGroup: "MARKETING" }],
    ["loại thông báo chữ thường", { type: "drop_reminder" }],
    ["loại thông báo quá 40 ký tự", { type: "A".repeat(41) }],
    ["không có người nhận", { recipientIds: [] }],
    ["người nhận không phải UUID", { recipientIds: ["abc"] }],
    ["người nhận bị lặp", { recipientIds: [USER_A, USER_A] }],
    [
      "quá số người nhận cho phép",
      {
        recipientIds: Array.from(
          { length: NOTIFY_MAX_RECIPIENTS + 1 },
          (_, i) => `0194f000-0000-7000-8000-${String(i).padStart(12, "0")}`,
        ),
      },
    ],
    ["tiêu đề trống", { title: "   " }],
    ["tiêu đề quá 150 ký tự", { title: "x".repeat(151) }],
    ["tiêu đề có xuống dòng", { title: "a\r\nBcc: x@evil.test" }],
    ["liên kết ra ngoài", { linkPath: "https://evil.test" }],
    ["liên kết giao thức tương đối", { linkPath: "//evil.test" }],
    ["khóa chống trùng quá dài", { dedupeKey: "k".repeat(94) }],
    ["đối tượng không phải UUID", { aggregateId: "1" }],
    ["trường thừa", { secret: "x" }],
  ])("từ chối %s", (_name, overrides) => {
    expect(() => buildNotifyEvent(valid(overrides))).toThrow(ZodError);
  });

  it("nhận khóa chống trùng dài đúng giới hạn 100 ký tự sau khi thêm tiền tố", () => {
    const event = buildNotifyEvent(valid({ dedupeKey: "k".repeat(93) }));
    expect(event.idempotencyKey).toHaveLength(100);
  });
});
