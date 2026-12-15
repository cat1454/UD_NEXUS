import { describe, expect, it } from "vitest";

import { DROP_MESSAGE_MAX_LENGTH } from "./room";
import { dropPinMessageSchema, dropReconnectDeadline, nextDropPrompt } from "./room-lifecycle";

const ROOM_ID = "0193a000-0000-7000-8000-00000000000a";
const MESSAGE_ID = "0193a000-0000-7000-8000-00000000000b";

describe("giữ chỗ khi mất kết nối (N03)", () => {
  it("hạn vào lại là 60 giây sau lúc mất kết nối", () => {
    expect(dropReconnectDeadline(new Date("2026-12-15T13:04:00.000Z"))).toEqual(
      new Date("2026-12-15T13:05:00.000Z"),
    );
  });
});

describe("câu hỏi gợi mở (N03, QT6)", () => {
  const questions = ["Ai gặp vấn đề này?", "  Đo kết quả thế nào?  "];

  it("lấy lần lượt theo số câu đã hiện, cắt khoảng trắng hai đầu", () => {
    expect(nextDropPrompt(questions, 0)).toEqual({ questionId: 1, text: "Ai gặp vấn đề này?" });
    expect(nextDropPrompt(questions, 1)).toEqual({ questionId: 2, text: "Đo kết quả thế nào?" });
  });

  it("hỏi hết thì dừng, không lặp lại câu cũ", () => {
    expect(nextDropPrompt(questions, 2)).toBeNull();
  });

  it.each([
    ["BTC chưa soạn câu nào", []],
    ["cột không phải mảng", { text: "câu" }],
    ["cột null", null],
    ["chỉ có phần tử hỏng", ["", "   ", 7, null, "a".repeat(DROP_MESSAGE_MAX_LENGTH + 1)]],
  ])("%s thì không có câu hỏi", (_name, raw) => {
    expect(nextDropPrompt(raw, 0)).toBeNull();
  });

  it("bỏ qua phần tử hỏng và giữ câu dài đúng giới hạn", () => {
    const longest = "a".repeat(DROP_MESSAGE_MAX_LENGTH);
    expect(nextDropPrompt([null, longest], 0)).toEqual({ questionId: 1, text: longest });
  });
});

describe("thân pin_message (WS-07)", () => {
  it("chuẩn hóa UUID về chữ thường", () => {
    expect(
      dropPinMessageSchema.parse({
        roomId: ROOM_ID.toUpperCase(),
        messageId: MESSAGE_ID.toUpperCase(),
        pinned: true,
      }),
    ).toEqual({ roomId: ROOM_ID, messageId: MESSAGE_ID, pinned: true });
  });

  it.each([
    ["thiếu pinned", { roomId: ROOM_ID, messageId: MESSAGE_ID }],
    ["pinned không phải boolean", { roomId: ROOM_ID, messageId: MESSAGE_ID, pinned: "true" }],
    ["messageId sai dạng", { roomId: ROOM_ID, messageId: "tin-1", pinned: true }],
    ["có trường lạ", { roomId: ROOM_ID, messageId: MESSAGE_ID, pinned: true, alias: "Cú" }],
  ])("từ chối khi %s", (_name, body) => {
    expect(dropPinMessageSchema.safeParse(body).success).toBe(false);
  });
});
