import { describe, expect, it } from "vitest";

import { buildPushMessage, isPushServiceEndpoint, pushKeysSchema } from "./push";

describe("isPushServiceEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:def",
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://db5p.notify.windows.com/w/?token=abc",
    "https://web.push.apple.com/QGuQ",
  ])("nhận máy chủ push của trình duyệt: %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(true);
  });

  it.each([
    "http://fcm.googleapis.com/fcm/send/abc",
    "https://fcm.googleapis.com:8443/fcm/send/abc",
    "https://fcm.googleapis.com.evil.test/abc",
    "https://evilfcm.googleapis.com/abc",
    "https://evil-push.apple.com/abc",
    "https://user:pass@web.push.apple.com/abc",
    "https://127.0.0.1/abc",
    "https://redis:6379/",
    "không phải URL",
  ])("từ chối địa chỉ khác để tránh SSRF: %s", (endpoint) => {
    expect(isPushServiceEndpoint(endpoint)).toBe(false);
  });
});

describe("pushKeysSchema", () => {
  const valid = { p256dh: `B${"a".repeat(86)}`, auth: "a".repeat(22) };

  it("nhận khóa đúng độ dài và từ chối khóa sai", () => {
    expect(pushKeysSchema.safeParse(valid).success).toBe(true);
    expect(pushKeysSchema.safeParse({ ...valid, p256dh: "abc" }).success).toBe(false);
    expect(pushKeysSchema.safeParse({ ...valid, auth: "a".repeat(23) }).success).toBe(false);
  });
});

describe("buildPushMessage", () => {
  it("giữ nội dung ngắn và để null phần không có", () => {
    expect(buildPushMessage({ eventId: "e1", title: "Có kết quả" })).toEqual({
      title: "Có kết quả",
      body: null,
      linkPath: null,
      tag: "e1",
    });
  });

  it("cắt nội dung dài để gói dưới giới hạn 4096 byte của dịch vụ push", () => {
    const message = buildPushMessage({
      eventId: "e1",
      title: "ộ".repeat(150),
      body: "ộ".repeat(2_000),
      linkPath: `/${"a".repeat(254)}`,
    });

    expect(message.body).toHaveLength(300);
    expect(message.body?.endsWith("…")).toBe(true);
    expect(Buffer.byteLength(JSON.stringify(message))).toBeLessThan(3_900);
  });
});
