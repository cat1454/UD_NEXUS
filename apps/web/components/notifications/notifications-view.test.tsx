import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { formatNotificationTime, safeNotificationLink } from "./notification-api";
import { NotificationsView } from "./notifications-view";

vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn() }) }));

describe("NotificationsView", () => {
  it("định dạng thời gian theo múi giờ Việt Nam và GMT+7", () => {
    expect(formatNotificationTime("2026-12-18T00:05:00.000Z")).toBe("18/12/2026 07:05 (GMT+7)");
  });

  it("chỉ chấp nhận đường dẫn nội bộ, từ chối URL giao thức và link rỗng", () => {
    expect(safeNotificationLink("/competitions/abc")).toBe("/competitions/abc");
    expect(safeNotificationLink("//outside.example/path")).toBeNull();
    expect(safeNotificationLink("https://outside.example/path")).toBeNull();
    expect(safeNotificationLink(null)).toBeNull();
  });

  it("chỉ hiển thị khung khóa tài khoản khi suspended", () => {
    const html = renderToStaticMarkup(<NotificationsView isSuspended />);
    expect(html).toContain("Tài khoản đang bị khóa");
    expect(html).toContain("gửi khiếu nại");
    expect(html.match(/role="status"/g)).toHaveLength(1);
    expect(html).not.toContain("role=" + '"tab"');
    expect(html).not.toContain("Đánh dấu tất cả đã đọc");
  });
});
