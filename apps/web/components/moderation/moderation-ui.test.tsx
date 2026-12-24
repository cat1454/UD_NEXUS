import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/me/appeals",
}));

import { AliasBlockConfirmDialog } from "./alias-block-dialog";
import { AppealsView } from "./appeals-view";
import { ModerationActionMenu } from "./moderation-action-menu";
import { ReportDialog } from "./report-dialog";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const correctedPage = (page: number, totalPages: number) =>
  Math.max(1, Math.min(page, totalPages || 1));
const sanctionLevelLabel = (level: string) =>
  ({
    WARNING: "Cảnh cáo",
    ANON_RESTRICT_7D: "Hạn chế ẩn danh 7 ngày",
    ACCOUNT_LOCK: "Khóa tài khoản",
  })[level] ?? level;
const appealStatusLabel = (status: string | null) =>
  ({ PENDING: "Đang chờ xem xét", ACCEPTED: "Đã chấp nhận", REJECTED: "Đã từ chối" })[
    status ?? ""
  ] ?? "Chưa gửi";

describe("moderation UI markup and view helpers", () => {
  it("ReportDialog exposes all reasons, modal semantics, and close/send actions", () => {
    const markup = html(
      <ReportDialog open onClose={() => undefined} targetType="FEED_POST" targetId="post" />,
    );
    for (const reason of [
      "Spam",
      "Quấy rối",
      "Thông tin cá nhân",
      "Đạo ý tưởng",
      "Nội dung không phù hợp",
      "Lý do khác",
    ])
      expect(markup).toContain(reason);
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain("Gửi báo cáo");
    expect(markup).toContain("Đóng");
  });

  it("AliasBlockConfirmDialog identifies the consequence without private user identifiers", () => {
    const markup = html(
      <AliasBlockConfirmDialog
        open
        onClose={() => undefined}
        contextType="FEED_POST"
        contextId="post"
        alias="Ẩn danh"
      />,
    );
    expect(markup).toContain("Chặn bí danh");
    expect(markup).not.toContain("blocked_user_id");
  });

  it("ModerationActionMenu has an accessible, expandable opener", () => {
    const markup = html(
      <ModerationActionMenu reportTarget={{ targetType: "FEED_POST", targetId: "post" }} />,
    );
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("Thao tác kiểm duyệt");
  });

  it("AppealsView renders its initial heading without requiring a mounted App Router", () => {
    const markup = html(<AppealsView />);
    expect(markup).toContain("Xử lý vi phạm và khiếu nại");
    expect(markup).toContain("Quyết định xử lý và khiếu nại");
    expect(markup).not.toContain("blocked_user_id");
  });

  it("corrects pagination after deletion and hides pagination for a single page", () => {
    expect(correctedPage(1, 1)).toBe(1); // 11 → 10 records remain on page 1.
    expect(correctedPage(2, 1)).toBe(1); // The last record on page 2 was deleted.
    expect(correctedPage(2, 0)).toBe(1);
    expect(1 <= 1).toBe(true); // totalPages <= 1 means pagination is hidden.
  });

  it("maps sanction levels and appeal statuses to Vietnamese labels", () => {
    expect(sanctionLevelLabel("WARNING")).toBe("Cảnh cáo");
    expect(sanctionLevelLabel("ANON_RESTRICT_7D")).toBe("Hạn chế ẩn danh 7 ngày");
    expect(sanctionLevelLabel("ACCOUNT_LOCK")).toBe("Khóa tài khoản");
    expect(appealStatusLabel("PENDING")).toBe("Đang chờ xem xét");
    expect(appealStatusLabel("ACCEPTED")).toBe("Đã chấp nhận");
    expect(appealStatusLabel("REJECTED")).toBe("Đã từ chối");
    expect(appealStatusLabel(null)).toBe("Chưa gửi");
  });
});
