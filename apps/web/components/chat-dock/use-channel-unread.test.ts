// Mở trang chỉ đọc danh sách tin nhắn một lần, nhưng không lỡ tin đến trong lúc đang nối realtime.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { loadLauncherData, handlers } = vi.hoisted(() => ({
  loadLauncherData: vi.fn(() => Promise.resolve({ data: { feed: [], saved: [] } })),
  handlers: new Map<string, () => void>(),
}));

vi.mock("./launcher-data", () => ({ loadLauncherData }));
vi.mock("socket.io-client", () => ({
  io: () => ({
    on: (event: string, handler: () => void) => handlers.set(event, handler),
    removeAllListeners: () => handlers.clear(),
    disconnect: () => {},
  }),
}));

import { refreshChannelUnread, subscribeChannelUnread } from "./use-channel-unread";

const WELL_AFTER_ALL_TIMERS_MS = 10_000;
let unsubscribe = () => {};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: () => {},
    removeEventListener: () => {},
  });
  vi.stubGlobal("window", { location: { origin: "http://localhost:3000" } });
  loadLauncherData.mockClear();
  unsubscribe = subscribeChannelUnread(() => {});
});

afterEach(() => {
  unsubscribe();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("danh sách Tin nhắn khi mở trang", () => {
  it("đọc đúng một lần, ngay sau khi nối realtime xong", async () => {
    expect(loadLauncherData).not.toHaveBeenCalled();

    handlers.get("connect")!();
    expect(loadLauncherData).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    expect(loadLauncherData).toHaveBeenCalledTimes(1);
  });

  it("vẫn đọc một lần khi không nối được realtime", async () => {
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    expect(loadLauncherData).toHaveBeenCalledTimes(1);
  });

  it("nối xong muộn, sau lần đọc dự phòng, thì đọc lại để không lỡ tin", async () => {
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    handlers.get("connect")!();
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    expect(loadLauncherData).toHaveBeenCalledTimes(2);
  });

  it("nối lại sau khi rớt mạng thì đọc lại một lần", async () => {
    handlers.get("connect")!();
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    handlers.get("connect")!();
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    expect(loadLauncherData).toHaveBeenCalledTimes(2);
  });

  it("có tin mới thì đọc lại, nhiều tin liền nhau gộp thành một lần", async () => {
    handlers.get("connect")!();
    for (let i = 0; i < 3; i += 1) handlers.get("channel_unread_changed")!();
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    expect(loadLauncherData).toHaveBeenCalledTimes(2);
  });

  it("mở danh sách trước khi nối xong cũng chỉ đọc một lần", async () => {
    refreshChannelUnread();
    handlers.get("connect")!();
    await vi.advanceTimersByTimeAsync(WELL_AFTER_ALL_TIMERS_MS);
    expect(loadLauncherData).toHaveBeenCalledTimes(1);
  });
});
