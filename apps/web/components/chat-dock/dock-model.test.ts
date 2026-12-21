import { describe, expect, it } from "vitest";

import {
  DOCK_MAX_ENTRIES,
  EMPTY_DOCK,
  conversationHref,
  countUnread,
  dockKey,
  dockLayout,
  dockReducer,
  fullPageKey,
  isDockHidden,
  isRecent,
  parseDock,
  serializeDock,
  totalUnread,
  type DockAction,
  type DockConversationRef,
  type DockState,
} from "./dock-model";

const gio: DockConversationRef = { kind: "feed", id: "aaa-1", alias: "Gió" };
const may: DockConversationRef = { kind: "saved", id: "bbb-2", alias: "Mây" };
const suoi: DockConversationRef = { kind: "feed", id: "ccc-3", alias: "Suối" };

function run(...actions: DockAction[]): DockState {
  return actions.reduce(dockReducer, EMPTY_DOCK);
}

const open = (conversation: DockConversationRef, now = 1): DockAction => ({
  type: "open",
  conversation,
  now,
});

describe("dockReducer", () => {
  it("mở cuộc trò chuyện mới ở đầu danh sách, mở lại thì không tạo bản trùng", () => {
    const state = run(open(gio), open(may), open(gio, 5));
    expect(state.entries.map((e) => e.alias)).toEqual(["Gió", "Mây"]);
    expect(state.entries.every((e) => !e.minimized)).toBe(true);
    expect(state.entries[0]!.key).toBe(dockKey("feed", "AAA-1"));
  });

  it("chỉ giữ tối đa hai khung mở: khung cũ nhất thu thành bong bóng", () => {
    const state = run(open(gio, 1), open(may, 2), open(suoi, 3));
    const layout = dockLayout(state);
    expect(layout.windows.map((e) => e.alias)).toEqual(["Mây", "Suối"]);
    expect(layout.bubbles.map((e) => e.alias)).toEqual(["Gió"]);
    expect(state.entries.find((e) => e.alias === "Gió")).toMatchObject({
      minimized: true,
      changedAt: 3,
    });
  });

  it("thu nhỏ, mở lại từ bong bóng và đóng hẳn", () => {
    let state = run(open(gio, 1), open(may, 2));
    state = dockReducer(state, { type: "minimize", key: dockKey("feed", "aaa-1"), now: 9 });
    expect(dockLayout(state).bubbles.map((e) => e.alias)).toEqual(["Gió"]);
    expect(dockReducer(state, { type: "minimize", key: dockKey("feed", "aaa-1"), now: 10 })).toBe(
      state,
    );
    state = dockReducer(state, open(gio, 11));
    expect(dockLayout(state).windows.map((e) => e.alias)).toEqual(["Mây", "Gió"]);
    state = dockReducer(state, { type: "close", key: dockKey("saved", "bbb-2") });
    expect(state.entries.map((e) => e.alias)).toEqual(["Gió"]);
  });

  it(`giới hạn ${DOCK_MAX_ENTRIES} cuộc trò chuyện, bỏ cuộc lâu nhất`, () => {
    const many = Array.from({ length: DOCK_MAX_ENTRIES + 2 }, (_, i) =>
      open({ kind: "feed", id: `id-${i}`, alias: `B${i}` }, i + 1),
    );
    const state = run(...many);
    expect(state.entries).toHaveLength(DOCK_MAX_ENTRIES);
    expect(state.entries.some((e) => e.alias === "B0")).toBe(false);
    expect(state.entries.filter((e) => !e.minimized)).toHaveLength(2);
  });

  it("chỉ đếm chưa đọc khi thu nhỏ, đánh dấu lúc tăng để bong bóng nảy một lần", () => {
    let state = run(open(gio, 1));
    const key = dockKey("feed", "aaa-1");
    state = dockReducer(state, { type: "minimize", key, now: 2 });
    state = dockReducer(state, { type: "unread", key, count: 2, now: 50 });
    expect(totalUnread(state)).toBe(2);
    expect(state.entries[0]!.bumpedAt).toBe(50);
    state = dockReducer(state, { type: "unread", key, count: 1, now: 60 });
    expect(state.entries[0]!.bumpedAt).toBe(50);
    state = dockReducer(state, open(gio, 70));
    expect(totalUnread(state)).toBe(0);
  });

  it("cuộc đang thu nhỏ có tin mới thì bật lên, vạch báo tin mới tắt khi hết giờ", () => {
    const key = dockKey("feed", "aaa-1");
    let state = run(open(gio, 1));
    state = dockReducer(state, { type: "minimize", key, now: 2 });
    state = dockReducer(state, { type: "pop", key, now: 40 });
    expect(state.entries[0]).toMatchObject({ minimized: false, poppedAt: 40, changedAt: 40 });
    expect(dockReducer(state, { type: "pop", key, now: 50 })).toBe(state);
    state = dockReducer(state, { type: "unpop", key });
    expect(state.entries[0]!.poppedAt).toBe(0);
    expect(dockReducer(state, { type: "unpop", key })).toBe(state);
  });

  it("mốc đã đọc chỉ tiến lên, không lùi lại", () => {
    const key = dockKey("feed", "aaa-1");
    let state = run(open(gio));
    state = dockReducer(state, { type: "seen", key, seenAt: "2026-12-21T10:00:00.000Z" });
    const later = dockReducer(state, { type: "seen", key, seenAt: "2026-12-21T09:00:00.000Z" });
    expect(later).toBe(state);
    expect(state.entries[0]!.seenAt).toBe("2026-12-21T10:00:00.000Z");
  });
});

describe("đếm tin chưa đọc", () => {
  const messages = [
    { isMine: false, createdAt: "2026-12-21T10:00:00.000Z" },
    { isMine: true, createdAt: "2026-12-21T10:01:00.000Z" },
    { isMine: false, createdAt: "2026-12-21T10:02:00.000Z" },
    { isMine: false, createdAt: "2026-12-21T10:03:00.000Z" },
  ];

  it("chỉ đếm tin của bên kia sau mốc đã thấy; chưa có mốc thì không đếm", () => {
    expect(countUnread(messages, "2026-12-21T10:00:30.000Z")).toBe(2);
    expect(countUnread(messages, null)).toBe(0);
    expect(countUnread(messages, "2026-12-21T10:03:00.000Z")).toBe(0);
  });
});

describe("ẩn khung nổi", () => {
  it("ẩn với khách, dưới lg và ở màn tập trung; hiện ở các trang khác", () => {
    expect(isDockHidden("/competitions", true)).toBe(false);
    expect(isDockHidden("/connections", true)).toBe(false);
    expect(isDockHidden("/competitions", false)).toBe(true);
    expect(isDockHidden("/competitions", true, false)).toBe(true);
    expect(isDockHidden("/drop/rooms/abc", true)).toBe(true);
    expect(isDockHidden("/connections/abc", true)).toBe(true);
    expect(isDockHidden("/saved-connections/abc", true)).toBe(true);
  });

  it("không vẽ trùng cuộc đang mở ở trang đầy đủ", () => {
    const state = run(open(gio, 1), open(may, 2));
    expect(fullPageKey("/connections/AAA-1")).toBe(dockKey("feed", "aaa-1"));
    expect(fullPageKey("/saved-connections/bbb-2")).toBe(dockKey("saved", "bbb-2"));
    expect(fullPageKey("/connections")).toBeNull();
    const layout = dockLayout(state, fullPageKey("/connections/aaa-1"));
    expect([...layout.windows, ...layout.bubbles].map((e) => e.alias)).toEqual(["Mây"]);
    expect(conversationHref(gio)).toBe("/connections/aaa-1");
    expect(conversationHref(may)).toBe("/saved-connections/bbb-2");
  });
});

describe("lưu vào sessionStorage", () => {
  it("giữ khung nào mở, khung nào thu nhỏ và mốc đã đọc; bỏ số chưa đọc", () => {
    let state = run(open(gio, 1), open(may, 2));
    state = dockReducer(state, { type: "minimize", key: dockKey("feed", "aaa-1"), now: 3 });
    state = dockReducer(state, {
      type: "seen",
      key: dockKey("saved", "bbb-2"),
      seenAt: "2026-12-21T10:00:00.000Z",
    });
    const restored = parseDock(serializeDock(state));
    expect(restored.entries.map((e) => [e.alias, e.minimized, e.seenAt])).toEqual([
      ["Mây", false, "2026-12-21T10:00:00.000Z"],
      ["Gió", true, null],
    ]);
    expect(restored.entries.every((e) => e.unread === 0 && e.changedAt === 0)).toBe(true);
  });

  it("bỏ qua dữ liệu hỏng, mã lạ và mục trùng; không mở quá hai khung", () => {
    expect(parseDock(null)).toBe(EMPTY_DOCK);
    expect(parseDock("{không phải json")).toBe(EMPTY_DOCK);
    expect(parseDock('{"kind":"feed"}')).toBe(EMPTY_DOCK);
    const restored = parseDock(
      JSON.stringify([
        { kind: "feed", id: "a-1", alias: "A", minimized: false },
        { kind: "feed", id: "a-1", alias: "Trùng", minimized: false },
        { kind: "other", id: "x", alias: "Lạ" },
        { kind: "saved", id: "../../admin", alias: "Đường dẫn" },
        { kind: "saved", id: "b-2", alias: "B", minimized: false },
        { kind: "feed", id: "c-3", alias: "C", minimized: false },
      ]),
    );
    expect(restored.entries.map((e) => e.alias)).toEqual(["A", "B", "C"]);
    expect(restored.entries.filter((e) => !e.minimized)).toHaveLength(2);
  });
});

describe("hiệu ứng chỉ chạy ngay sau thay đổi", () => {
  it("xóa mốc hiệu ứng sau khi chạy để khung gắn lại khi chuyển trang không chạy lại", () => {
    expect(isRecent(1000, 1100)).toBe(true);
    expect(isRecent(1000, 5000)).toBe(false);
    let state = run(open(gio, 10));
    state = dockReducer(state, { type: "minimize", key: dockKey("feed", "aaa-1"), now: 20 });
    state = dockReducer(state, {
      type: "unread",
      key: dockKey("feed", "aaa-1"),
      count: 1,
      now: 30,
    });
    expect(state.entries[0]).toMatchObject({ changedAt: 20, bumpedAt: 30 });
    const settled = dockReducer(state, { type: "settle" });
    expect(settled.entries[0]).toMatchObject({ changedAt: 0, bumpedAt: 0, unread: 1 });
    expect(dockReducer(settled, { type: "settle" })).toBe(settled);
  });
});
