import { createECDH, randomBytes } from "node:crypto";

import { ConfigError, buildPushMessage } from "@ud-nexus/core";
import { describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys } from "web-push";

import { createWebPushSender, readVapidConfig, type PushTarget } from "./web-push";

// Khóa sinh trong bộ nhớ cho từng lần chạy test, không dùng ở môi trường nào.
const keys = generateVAPIDKeys();
const vapid = { ...keys, subject: "mailto:test@example.test" };
const message = buildPushMessage({
  eventId: "0194f000-0000-7000-8000-0000000000e1",
  title: "Đã có kết quả",
  linkPath: "/results",
});

function device(overrides: Partial<PushTarget> = {}): PushTarget {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/abc",
    p256dh: ecdh.getPublicKey("base64url"),
    authSecret: randomBytes(16).toString("base64url"),
    ...overrides,
  };
}

function respondWith(status: number) {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status })));
}

describe("readVapidConfig", () => {
  const env = {
    VAPID_PUBLIC_KEY: keys.publicKey,
    VAPID_PRIVATE_KEY: keys.privateKey,
    VAPID_SUBJECT: vapid.subject,
  };

  it("bỏ trống cả ba biến thì tắt Web Push", () => {
    expect(readVapidConfig({})).toBeUndefined();
    expect(
      readVapidConfig({ VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: " ", VAPID_SUBJECT: "" }),
    ).toBeUndefined();
  });

  it("đọc đủ cấu hình hợp lệ", () => {
    expect(readVapidConfig(env)).toEqual(vapid);
  });

  it.each([
    ["thiếu khóa riêng", { VAPID_PRIVATE_KEY: "" }],
    ["hai khóa khác cặp", { VAPID_PUBLIC_KEY: generateVAPIDKeys().publicKey }],
    ["khóa riêng sai định dạng", { VAPID_PRIVATE_KEY: "abc" }],
    ["địa chỉ liên hệ sai", { VAPID_SUBJECT: "test@example.test" }],
  ])("%s thì dừng lúc khởi động và không in khóa riêng", (_, override) => {
    const read = () => readVapidConfig({ ...env, ...override });

    expect(read).toThrow(ConfigError);
    expect(read).not.toThrow(keys.privateKey);
  });
});

describe("createWebPushSender", () => {
  it("gửi nội dung đã mã hóa, ký VAPID, có hạn giữ và topic theo sự kiện", async () => {
    const fetchFn = respondWith(201);
    const target = device();

    expect(await createWebPushSender(vapid, fetchFn)(target, message)).toBe("SENT");

    const [url, init] = fetchFn.mock.calls[0] ?? [];
    const headers = new Headers(init?.headers);
    expect(url).toBe(target.endpoint);
    expect(init).toMatchObject({ method: "POST", redirect: "manual" });
    expect(headers.get("authorization")).toMatch(/^vapid t=.+, ?k=/);
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("ttl")).toBe("86400");
    expect(headers.get("topic")).toBe("0194f0000000700080000000000000e1");
    expect(Buffer.from(init?.body as Uint8Array).includes("kết quả")).toBe(false);
  });

  it.each([
    [404, "GONE"],
    [410, "GONE"],
    [429, "UNAVAILABLE"],
    [503, "UNAVAILABLE"],
    [403, "REJECTED"],
    [302, "REJECTED"],
  ])("mã %i của dịch vụ push thành %s", async (status, expected) => {
    expect(await createWebPushSender(vapid, respondWith(status))(device(), message)).toBe(expected);
  });

  it("lỗi mạng là lỗi tạm thời", async () => {
    const fetchFn = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));

    expect(await createWebPushSender(vapid, fetchFn)(device(), message)).toBe("UNAVAILABLE");
  });

  it("không gọi ra ngoài khi endpoint không phải máy chủ push hoặc khóa thiết bị hỏng", async () => {
    const fetchFn = respondWith(201);
    const send = createWebPushSender(vapid, fetchFn);

    expect(await send(device({ endpoint: "https://127.0.0.1/x" }), message)).toBe("REJECTED");
    expect(await send(device({ p256dh: `B${"a".repeat(86)}` }), message)).toBe("REJECTED");
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
