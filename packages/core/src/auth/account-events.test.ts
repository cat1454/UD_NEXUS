import { describe, expect, it } from "vitest";

import { parseUserSuspendedMessage, userSuspendedMessage } from "./account-events";

const USER_ID = "0193d6a1-7c2e-7b3f-9a10-5d2c4e6f8a90";

describe("tin nhắn user:suspended", () => {
  it("đọc lại đúng userId đã phát", () => {
    expect(parseUserSuspendedMessage(userSuspendedMessage(USER_ID))).toBe(USER_ID);
  });

  it("chuẩn hóa userId về chữ thường để khớp id trong CSDL", () => {
    expect(parseUserSuspendedMessage(userSuspendedMessage(USER_ID.toUpperCase()))).toBe(USER_ID);
  });

  it.each([
    ["không phải JSON", "abc"],
    ["thiếu userId", "{}"],
    ["userId không phải UUID", '{"userId":"1"}'],
    ["không phải object", '"0193d6a1-7c2e-7b3f-9a10-5d2c4e6f8a90"'],
  ])("bỏ qua thân %s", (_name, raw) => {
    expect(parseUserSuspendedMessage(raw)).toBeNull();
  });
});
