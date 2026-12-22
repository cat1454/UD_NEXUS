// Chạy đúng tệp public/sw.js trong môi trường giả của service worker.
import { readFileSync } from "node:fs";
import path from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

const source = readFileSync(path.join(import.meta.dirname, "../../public/sw.js"), "utf8");
const ORIGIN = "https://nexus.test";

type Listener = (event: Record<string, unknown>) => void;

function load(openWindows: { url: string; focus: () => unknown }[] = []) {
  const listeners = new Map<string, Listener>();
  const showNotification = vi.fn((_title: string, _options: Record<string, unknown>) =>
    Promise.resolve(),
  );
  const openWindow = vi.fn(() => Promise.resolve());
  const self = {
    location: { origin: ORIGIN },
    registration: { showNotification },
    clients: { matchAll: () => Promise.resolve(openWindows), openWindow, claim: vi.fn() },
    skipWaiting: vi.fn(),
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
  };
  runInNewContext(source, { self, URL });
  const dispatch = async (type: string, event: Record<string, unknown>) => {
    let work: unknown;
    listeners.get(type)?.({ ...event, waitUntil: (promise: unknown) => (work = promise) });
    await work;
  };
  return { listeners, showNotification, openWindow, dispatch };
}

const push = (value: unknown) => ({ data: { json: () => value } });

describe("service worker", () => {
  it("không chặn yêu cầu mạng và không dùng Cache Storage", () => {
    expect([...load().listeners.keys()].sort()).toEqual([
      "activate",
      "install",
      "notificationclick",
      "push",
    ]);
    expect(source).not.toMatch(/\bcaches\b|indexedDB/);
  });

  it("hiện thông báo theo PushMessage", async () => {
    const { dispatch, showNotification } = load();

    await dispatch(
      "push",
      push({ title: "Đã có kết quả", body: null, linkPath: "/results?x=1", tag: "e1" }),
    );

    expect(showNotification).toHaveBeenCalledWith(
      "Đã có kết quả",
      expect.objectContaining({ tag: "e1", data: { url: `${ORIGIN}/results?x=1` } }),
    );
  });

  it.each(["https://evil.test/x", "//evil.test/x", "/\\evil.test", "javascript:alert(1)", null, 5])(
    "đường dẫn không thuộc ứng dụng thì mở Trung tâm thông báo: %s",
    async (linkPath) => {
      const { dispatch, showNotification } = load();

      await dispatch("push", push({ title: "x", linkPath }));

      expect(showNotification.mock.calls[0]?.[1].data).toEqual({ url: `${ORIGIN}/notifications` });
    },
  );

  it("dữ liệu hỏng hoặc trống vẫn hiện thông báo chung", async () => {
    const { dispatch, showNotification } = load();
    const broken = {
      data: {
        json: () => {
          throw new SyntaxError("hỏng");
        },
      },
    };

    await dispatch("push", broken);
    await dispatch("push", { data: null });

    expect(showNotification.mock.calls.map(([title]) => title)).toEqual(["UD_NEXUS", "UD_NEXUS"]);
  });

  it("chạm thông báo thì về đúng trang đang mở, không có thì mở cửa sổ mới", async () => {
    const focus = vi.fn();
    const url = `${ORIGIN}/drop`;
    const notification = { close: vi.fn(), data: { url } };

    const opened = load([{ url, focus }]);
    await opened.dispatch("notificationclick", { notification });
    expect(focus).toHaveBeenCalledOnce();
    expect(opened.openWindow).not.toHaveBeenCalled();

    const other = load([{ url: `${ORIGIN}/me`, focus }]);
    await other.dispatch("notificationclick", { notification });
    expect(other.openWindow).toHaveBeenCalledWith(url);
    expect(notification.close).toHaveBeenCalledTimes(2);
  });
});
