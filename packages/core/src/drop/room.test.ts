import { describe, expect, it } from "vitest";

import { toSocketError, ApiError } from "../api/errors";
import { validationError } from "../api/validation";
import {
  DROP_MESSAGE_MAX_LENGTH,
  checkDropMessageContent,
  dropMessagePurgeAfter,
  dropMessageTextSchema,
  dropRoomClock,
  dropRoomRefSchema,
  dropSendMessageSchema,
  isAnonRestricted,
  type DropRoomTiming,
} from "./room";

const OPENED_AT = new Date("2026-12-15T13:02:00.000Z");
const DISCUSSION_END = new Date("2026-12-15T13:10:00.000Z");
const CHOICE_END = new Date("2026-12-15T13:11:30.000Z");
const ROOM_ID = "0193a000-0000-7000-8000-000000000001";
const MSG_ID = "0193a000-0000-7000-8000-000000000002";

const room = (overrides: Partial<DropRoomTiming> = {}): DropRoomTiming => ({
  status: "DISCUSSING",
  discussionEndsAt: DISCUSSION_END,
  choiceEndsAt: CHOICE_END,
  closedAt: null,
  ...overrides,
});

const at = (base: Date, offsetMs: number) => new Date(base.getTime() + offsetMs);

describe("đồng hồ phòng theo giờ máy chủ (N03, QT5)", () => {
  it("lúc mở phòng còn đủ 8 phút thảo luận", () => {
    expect(dropRoomClock(room(), OPENED_AT)).toEqual({
      status: "DISCUSSING",
      phaseEndsAt: DISCUSSION_END,
      remainingSeconds: 480,
    });
  });

  it.each([
    ["1 ms trước mốc hết thảo luận", at(DISCUSSION_END, -1), "DISCUSSING", 1],
    ["đúng mốc hết thảo luận", DISCUSSION_END, "CHOOSING", 90],
    ["1 ms trước mốc hết lựa chọn", at(CHOICE_END, -1), "CHOOSING", 1],
    ["đúng mốc hết lựa chọn", CHOICE_END, "CLOSED", 0],
    ["rất lâu sau phiên", at(CHOICE_END, 3_600_000), "CLOSED", 0],
  ])("%s", (_name, now, status, remainingSeconds) => {
    expect(dropRoomClock(room(), now)).toMatchObject({ status, remainingSeconds });
  });

  it("trạng thái CHOOSING đã ghi thắng đồng hồ còn trong giờ thảo luận", () => {
    expect(dropRoomClock(room({ status: "CHOOSING" }), OPENED_AT)).toMatchObject({
      status: "CHOOSING",
      phaseEndsAt: CHOICE_END,
    });
  });

  it.each(["ENDED_EARLY", "CLOSED"])("phòng %s không còn đếm ngược", (status) => {
    const closedAt = at(OPENED_AT, 60_000);
    expect(dropRoomClock(room({ status, closedAt }), at(closedAt, 1_000))).toEqual({
      status,
      phaseEndsAt: closedAt,
      remainingSeconds: 0,
    });
  });
});

describe("nội dung tin nhắn (WS-04)", () => {
  const parse = (text: unknown) => dropMessageTextSchema.safeParse(text);

  it("cắt hai đầu, giữ xuống dòng", () => {
    expect(parse("  dòng 1\ndòng 2  ").data).toBe("dòng 1\ndòng 2");
  });

  it.each([
    ["rỗng", ""],
    ["toàn khoảng trắng", "   \n\t "],
    ["toàn ký tự zero-width", "​​﻿"],
    ["chứa NUL", "a\u0000b"],
    ["không phải chuỗi", 12],
  ])("từ chối tin %s", (_name, text) => {
    expect(parse(text).success).toBe(false);
  });

  it("nhận đúng 1000 ký tự và từ chối 1001 ký tự", () => {
    expect(parse("a".repeat(DROP_MESSAGE_MAX_LENGTH)).success).toBe(true);
    expect(parse("a".repeat(DROP_MESSAGE_MAX_LENGTH + 1)).success).toBe(false);
  });

  it("đếm theo code point như CSDL: 1000 emoji hợp lệ dù dài 2000 đơn vị UTF-16", () => {
    expect(parse("😀".repeat(DROP_MESSAGE_MAX_LENGTH)).success).toBe(true);
    expect(parse("😀".repeat(DROP_MESSAGE_MAX_LENGTH + 1)).success).toBe(false);
  });

  it("độ dài tính sau khi cắt khoảng trắng hai đầu", () => {
    expect(parse(`  ${"a".repeat(DROP_MESSAGE_MAX_LENGTH)}  `).success).toBe(true);
  });
});

describe("thân sự kiện từ client", () => {
  it("nhận đúng ba trường của send_message", () => {
    expect(
      dropSendMessageSchema.safeParse({ roomId: ROOM_ID, clientMsgId: MSG_ID, text: "chào" })
        .success,
    ).toBe(true);
  });

  it.each([
    ["thiếu clientMsgId", { roomId: ROOM_ID, text: "chào" }],
    ["clientMsgId không phải UUID", { roomId: ROOM_ID, clientMsgId: "1", text: "chào" }],
    [
      "tự khai người gửi",
      { roomId: ROOM_ID, clientMsgId: MSG_ID, text: "chào", participantId: MSG_ID },
    ],
    ["không phải đối tượng", "chào"],
    ["không có gì", undefined],
  ])("từ chối send_message %s", (_name, body) => {
    expect(dropSendMessageSchema.safeParse(body).success).toBe(false);
  });

  it("chuẩn hóa UUID trước khi chọn kênh và khóa chống trùng", () => {
    const roomId = ROOM_ID.toUpperCase();
    expect(dropRoomRefSchema.parse({ roomId })).toEqual({ roomId: ROOM_ID });
    expect(
      dropSendMessageSchema.parse({ roomId, clientMsgId: MSG_ID.toUpperCase(), text: "chào" }),
    ).toEqual({ roomId: ROOM_ID, clientMsgId: MSG_ID, text: "chào" });
  });

  it("roomId phải là UUID", () => {
    expect(dropRoomRefSchema.safeParse({ roomId: ROOM_ID }).success).toBe(true);
    expect(dropRoomRefSchema.safeParse({ roomId: "phong-1" }).success).toBe(false);
  });
});

describe("lọc nội dung tin nhắn (CONTENT_FILTERED, QT5)", () => {
  it("tin thảo luận bình thường được qua", () => {
    expect(
      checkDropMessageContent("Mình nghĩ nên khảo sát 20 bạn trước khi làm bản mẫu."),
    ).toBeNull();
  });

  it.each([
    ["số điện thoại", "gọi mình 0912345678 nhé", "0912345678"],
    ["email", "gửi vào ai.do@sv.udn.vn nha", "ai.do@sv.udn.vn"],
    ["liên kết", "xem ở facebook.com/toi nhé", "facebook.com/toi"],
    ["tên tài khoản", "tìm @nguyenvana trên Zalo", "@nguyenvana"],
  ])("đánh dấu đúng đoạn chứa %s", (_name, text, excerpt) => {
    const violation = checkDropMessageContent(text);
    expect(violation?.segments.map((segment) => segment.excerpt)).toEqual([excerpt]);
    expect(violation?.isInappropriate).toBe(false);
  });

  it("chặn ngôn từ không phù hợp", () => {
    expect(checkDropMessageContent("đụ má cái ý này")?.isInappropriate).toBe(true);
  });
});

describe("hạn chế tính năng ẩn danh (QT11)", () => {
  const now = OPENED_AT;
  it.each([
    ["đang hoạt động", "ACTIVE", null, false],
    ["bị hạn chế còn hạn", "ANON_RESTRICTED", at(now, 1), true],
    ["bị hạn chế không ghi hạn", "ANON_RESTRICTED", null, true],
    ["hạn chế vừa hết đúng lúc này", "ANON_RESTRICTED", now, false],
    ["hạn chế đã hết", "ANON_RESTRICTED", at(now, -1), false],
  ])("tài khoản %s", (_name, accountStatus, anonRestrictedUntil, expected) => {
    expect(isAnonRestricted({ accountStatus, anonRestrictedUntil }, now)).toBe(expected);
  });
});

describe("hạn lưu tin nhắn (QT12, D15)", () => {
  it("xóa được sau đúng 90 ngày", () => {
    expect(dropMessagePurgeAfter(OPENED_AT).toISOString()).toBe("2027-03-15T13:02:00.000Z");
  });
});

describe("lỗi trong ack Socket.IO", () => {
  it("giữ mã, gợi ý, chi tiết và correlationId của lỗi nghiệp vụ", () => {
    const parsed = dropRoomRefSchema.safeParse({});
    const error = validationError("body", parsed.error!);
    expect(toSocketError(error, "corr-1")).toMatchObject({
      errorCode: "VALIDATION_ERROR",
      correlationId: "corr-1",
      details: { fields: [{ location: "body", field: "roomId" }] },
    });
    expect(toSocketError(new ApiError("NOT_FOUND"), "c").hint).not.toBe("");
  });

  it("không lộ thông điệp của lỗi lạ", () => {
    const body = toSocketError(new Error("password=123 ở bảng users"), "corr-2");
    expect(body.errorCode).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(body)).not.toContain("password");
  });
});
