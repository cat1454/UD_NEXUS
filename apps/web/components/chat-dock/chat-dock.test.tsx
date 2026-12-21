// Kiểm cấu trúc HTML và ARIA của khung trò chuyện nổi (render tĩnh, không cần DOM).
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";

import { ChatDock, latestUnreadAnnouncement } from "./chat-dock";
import { DockLauncher, toLauncherItems } from "./dock-launcher";
import { isPlainClick } from "./dock-link";
import { EMPTY_DOCK, dockReducer, type DockState } from "./dock-model";
import {
  getDockState,
  isDockActive,
  isDockTrusted,
  openInDock,
  resetDockForTests,
} from "./dock-store";
import { DockBubble, DockWindowFrame } from "./dock-window";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

afterEach(() => resetDockForTests());

describe("DockWindowFrame", () => {
  const markup = html(
    <DockWindowFrame
      title="Gió"
      source="Bảng tin"
      timeText="Còn 9 giờ"
      timeTone="warning"
      timeLeft={{ text: "còn 9 giờ", percent: 12, tone: "warning" }}
      fullHref="/connections/abc"
      menuItems={[{ key: "leave", label: "Rời kênh", onSelect: () => {} }]}
      onMinimize={() => {}}
      onClose={() => {}}
    >
      <p>Nội dung</p>
    </DockWindowFrame>,
  );

  it("là vùng có tên, không phải hộp thoại", () => {
    expect(markup).toMatch(/<section[^>]*aria-label="Trò chuyện với Gió"/);
    expect(markup).not.toContain('role="dialog"');
    expect(markup).toContain('tabindex="-1"');
  });

  it("đầu khung có bí danh, nguồn, đồng hồ Còn và đủ bốn nút", () => {
    expect(markup).toMatch(/<h2[^>]*>Gió<\/h2>/);
    expect(markup).toContain("Bảng tin");
    expect(markup).toContain("Còn 9 giờ");
    expect(markup).toContain("text-warning");
    expect(markup).not.toContain("text-danger");
    expect(markup).toContain('aria-label="Thao tác với kênh của Gió"');
    expect(markup).toContain('aria-label="Thu nhỏ trò chuyện với Gió"');
    expect(markup).toContain('href="/connections/abc"');
    expect(markup).toContain('aria-label="Đóng khung trò chuyện với Gió"');
  });

  it("phẳng theo bản duyệt 21/12: 328 × 448 px, bo 8 px hai góc trên, viền 1 px, bóng nhẹ", () => {
    expect(markup).toContain("w-82");
    expect(markup).toContain("h-112");
    expect(markup).toContain("rounded-t-md");
    expect(markup).toContain("shadow-md");
    expect(markup).toContain("bg-transparent");
    expect(markup).not.toContain("ui-enter");
  });

  it("không có ảnh đại diện thật, chỉ chữ cái đầu của bí danh", () => {
    expect(markup).not.toContain("<img");
  });
});

describe("DockBubble", () => {
  it("bong bóng có tên đọc kèm số chưa đọc, huy hiệu nảy khi có tin mới", () => {
    const markup = html(
      <DockBubble alias="Cú Công nghệ" unread={3} bump onOpen={() => {}} onClose={() => {}} />,
    );
    expect(markup).toContain('aria-label="Mở trò chuyện với Cú Công nghệ, 3 tin chưa đọc"');
    expect(markup).toContain(">CC</span>");
    expect(markup).toContain("ui-pop");
    expect(markup).toContain('aria-label="Đóng trò chuyện với Cú Công nghệ"');
    const quiet = html(<DockBubble alias="Gió" unread={0} onOpen={() => {}} onClose={() => {}} />);
    expect(quiet).toContain('aria-label="Mở trò chuyện với Gió"');
    expect(quiet).not.toContain("ui-pop");
    expect(
      html(<DockBubble alias="Gió" unread={120} onOpen={() => {}} onClose={() => {}} />),
    ).toContain("99+");
  });
});

describe("DockBubble khi chưa xác nhận", () => {
  it("chưa xác nhận thuộc tài khoản này thì không hiện bí danh đã lưu", () => {
    const markup = html(<DockBubble alias="" unread={0} onOpen={() => {}} onClose={() => {}} />);
    expect(markup).toContain('aria-label="Mở trò chuyện đang tải"');
    expect(markup).toContain(">…</span>");
  });
});

describe("DockLauncher", () => {
  it("nút Tin nhắn đóng sẵn, báo tổng chưa đọc", () => {
    const markup = html(<DockLauncher totalUnread={2} openKeys={new Set()} />);
    expect(markup).toContain("Tin nhắn");
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain('aria-label="Tin nhắn, 2 tin chưa đọc"');
  });

  it("danh sách chỉ gồm kênh còn nhắn được, hạn gần nhất lên trước", () => {
    const now = Date.parse("2026-12-21T00:00:00.000Z");
    const inHours = (h: number) => new Date(now + h * 3_600_000).toISOString();
    const base = {
      postId: "p",
      requestExpiresAt: inHours(1),
      choiceDeadlineAt: null,
      myRevealChoice: false,
    };
    const data = toLauncherItems(
      [
        { ...base, connectionId: "a", peerAlias: "Xa", status: "OPEN", expiresAt: inHours(60) },
        { ...base, connectionId: "b", peerAlias: "Gần", status: "OPEN", expiresAt: inHours(5) },
        { ...base, connectionId: "c", peerAlias: "Hết", status: "EXPIRED", expiresAt: inHours(-1) },
        { ...base, connectionId: "d", peerAlias: "Chờ", status: "REQUESTED", expiresAt: null },
      ],
      [
        { savedConnectionId: "s1", peerAlias: "Mây", status: "OPEN", expiresAt: inHours(100) },
        { savedConnectionId: "s2", peerAlias: "Đóng", status: "CLOSED", expiresAt: inHours(100) },
      ],
      now,
    );
    expect(data.feed.map((i) => i.alias)).toEqual(["Gần", "Xa"]);
    expect(data.feed[0]!.snapshot?.tone).toBe("warning");
    expect(data.saved.map((i) => i.alias)).toEqual(["Mây"]);
    expect(data.saved[0]).toMatchObject({ kind: "saved", source: "Phiên ghép đội" });
  });
});

describe("ChatDock", () => {
  it("không vẽ gì khi render trên máy chủ (chưa biết màn hình) nên không lệch HTML", () => {
    expect(html(<ChatDock path="/competitions" />)).toBe("");
  });

  it("danh sách chỉ mở vào khung nổi khi khung nổi đang hiện", () => {
    expect(isDockActive()).toBe(false);
    expect(isDockTrusted("feed:abc")).toBe(false);
    openInDock({ kind: "feed", id: "abc", alias: "Gió" });
    expect(getDockState().entries.map((e) => e.alias)).toEqual(["Gió"]);
    // Mở bằng tay trong lần tải trang này: được hiện bí danh ngay, không chờ API.
    expect(isDockTrusted("feed:abc")).toBe(true);
  });

  it("thông báo cho trình đọc màn hình cuộc thu nhỏ vừa có tin mới", () => {
    let state: DockState = EMPTY_DOCK;
    state = dockReducer(state, {
      type: "open",
      conversation: { kind: "feed", id: "a", alias: "Gió" },
      now: 1,
    });
    state = dockReducer(state, { type: "minimize", key: "feed:a", now: 2 });
    expect(latestUnreadAnnouncement(state)).toBe("");
    state = dockReducer(state, { type: "unread", key: "feed:a", count: 2, now: 3 });
    expect(latestUnreadAnnouncement(state)).toBe("Gió: 2 tin chưa đọc");
  });

  it("chỉ bấm chuột trái không kèm phím mới mở tại chỗ", () => {
    const click = {
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      defaultPrevented: false,
    };
    expect(isPlainClick(click)).toBe(true);
    expect(isPlainClick({ ...click, ctrlKey: true })).toBe(false);
    expect(isPlainClick({ ...click, metaKey: true })).toBe(false);
    expect(isPlainClick({ ...click, button: 1 })).toBe(false);
  });
});
