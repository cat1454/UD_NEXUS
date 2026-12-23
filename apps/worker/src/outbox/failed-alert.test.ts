import { ConfigError } from "@ud-nexus/core";
import type { PrismaClient } from "@ud-nexus/db";
import { describe, expect, it, vi } from "vitest";

import { createOutboxFailedAlert, readOpsAlertUrl } from "./failed-alert";

const URL_SECRET = "https://hooks.example.test/secret-token";

function setup(events: { id: string; eventType: string }[], alertUrl: string | undefined) {
  const claimed = new Set<string>();
  const findMany = vi.fn(() => Promise.resolve(events));
  const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(null, { status: 204 })));
  const alert = createOutboxFailedAlert({
    prisma: () => ({ outboxEvent: { findMany } }) as unknown as PrismaClient,
    markers: {
      set: (key) => Promise.resolve(claimed.has(key) ? null : (claimed.add(key), "OK")),
      del: (...keys) => Promise.resolve(keys.filter((key) => claimed.delete(key)).length),
    },
    alertUrl,
    environment: "https://nexus.example.test",
    logger: { info: vi.fn(), error: vi.fn() },
    fetch: send,
  });
  return { alert, findMany, send };
}

const EVENTS = [
  { id: "e-1", eventType: "NOTIFY" },
  { id: "e-2", eventType: "NOTIFY" },
  { id: "e-3", eventType: "CERTIFICATE_RENDER" },
];

describe("cảnh báo Outbox FAILED (T-114)", () => {
  it("gộp theo loại, mỗi sự kiện chỉ báo một lần và không lộ mã sự kiện", async () => {
    const { alert, send } = setup(EVENTS, URL_SECRET);
    expect(await alert.run()).toBe(3);
    const body = send.mock.calls[0]![1]!.body as string;
    expect(JSON.parse(body)).toMatchObject({
      text: expect.stringContaining("3 sự kiện Outbox") as string,
      content: expect.stringContaining("NOTIFY 2, CERTIFICATE_RENDER 1") as string,
    });
    expect(body).not.toContain("e-1");
    expect(await alert.run()).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("webhook lỗi thì lượt sau báo lại và lỗi không chứa địa chỉ webhook", async () => {
    const { alert, send } = setup(EVENTS, URL_SECRET);
    send.mockRejectedValueOnce(new Error(`fetch failed ${URL_SECRET}`));
    await expect(alert.run()).rejects.toThrow(/^Không gọi được webhook cảnh báo$/);
    send.mockResolvedValueOnce(new Response(null, { status: 500 }));
    await expect(alert.run()).rejects.toThrow("Webhook cảnh báo trả mã 500");
    expect(await alert.run()).toBe(3);
  });

  it("chưa đặt webhook thì không đọc CSDL", async () => {
    const { alert, findMany, send } = setup(EVENTS, undefined);
    expect(await alert.run()).toBe(0);
    expect(findMany).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it("đọc cấu hình: trống là tắt, chỉ nhận https và không lộ giá trị khi sai", () => {
    expect(readOpsAlertUrl({})).toBeUndefined();
    expect(readOpsAlertUrl({ OPS_ALERT_URL: "  " })).toBeUndefined();
    expect(readOpsAlertUrl({ OPS_ALERT_URL: ` ${URL_SECRET} ` })).toBe(URL_SECRET);
    for (const value of ["http://hooks.example.test/secret-token", "secret-token"]) {
      expect(() => readOpsAlertUrl({ OPS_ALERT_URL: value })).toThrow(ConfigError);
      expect(() => readOpsAlertUrl({ OPS_ALERT_URL: value })).not.toThrow(/secret-token/);
    }
  });
});
