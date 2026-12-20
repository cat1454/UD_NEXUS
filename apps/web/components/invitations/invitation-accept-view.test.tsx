import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  InvitationAccepted,
  InvitationAcceptView,
  InvitationCard,
  InvitationUnavailable,
} from "./invitation-accept-view";
import { describeExpiry, invitationBadgeLabel } from "./invitation-display";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

const NOW = Date.parse("2026-12-20T05:00:00.000Z");
const preview = {
  kind: "JUDGE" as const,
  targetName: "Hackathon ĐMST 2027",
  expiresAt: "2026-12-27T16:59:00.000Z",
};
const returnToPath = "/invitations/tok-123";

describe("invitation-display", () => {
  it("ghi hạn theo giờ Việt Nam và báo sắp hết hạn khi còn dưới 24 giờ", () => {
    expect(describeExpiry(preview.expiresAt, NOW)).toEqual({
      label: "23:59, 27/12/2026",
      soon: false,
    });
    expect(describeExpiry("2026-12-20T15:00:00.000Z", NOW).soon).toBe(true);
    expect(invitationBadgeLabel("JUDGE")).toBe("Lời mời làm giám khảo");
  });
});

describe("InvitationAcceptView", () => {
  it("hiện khung tải có nhãn trong lúc kiểm tra lời mời", () => {
    const html = renderToStaticMarkup(<InvitationAcceptView token="tok-123" />);
    expect(html).toContain("Đang kiểm tra lời mời");
    expect(html).toContain('aria-busy="true"');
  });
});

describe("InvitationCard", () => {
  it("khách thấy vai trò, hạn, việc sau khi nhận và nút đăng nhập giữ returnTo", () => {
    const html = renderToStaticMarkup(
      <InvitationCard
        preview={preview}
        session={{ status: "guest" }}
        returnToPath={returnToPath}
        nowMs={NOW}
      />,
    );
    expect(html).toContain("Lời mời làm giám khảo");
    expect(html).toContain("<h1");
    expect(html).toContain("Hackathon ĐMST 2027");
    expect(html).toContain("<dt");
    expect(html).toContain("Vai trò");
    expect(html).toContain("23:59, 27/12/2026");
    expect(html).toContain("khai báo xung đột lợi ích");
    expect(html).toContain(`href="/login?returnTo=${encodeURIComponent(returnToPath)}"`);
    expect(html).toContain("Đăng nhập để chấp nhận");
    expect(html).not.toContain("Dùng tài khoản khác");
    expect(html).not.toContain("Từ chối");
  });

  it("đã đăng nhập thì luôn ghi tài khoản đang dùng kèm lối dùng tài khoản khác", () => {
    const html = renderToStaticMarkup(
      <InvitationCard
        preview={preview}
        session={{
          status: "authenticated",
          fullName: "Lê Văn C",
          email: "le.van.c@dut.udn.vn",
          consentRequired: false,
        }}
        returnToPath={returnToPath}
        nowMs={NOW}
      />,
    );
    expect(html).toContain("Lê Văn C");
    expect(html).toContain("le.van.c@dut.udn.vn");
    expect(html).toContain("Dùng tài khoản khác");
    expect(html).toContain("Chấp nhận lời mời");
    // Bố cục nút giống nhau ở mọi trạng thái: kéo hết bề ngang trên điện thoại.
    expect(html).toContain("w-full sm:w-auto");
  });

  it("nút chấp nhận hiện nhãn chờ khi đang gửi", () => {
    const html = renderToStaticMarkup(
      <InvitationCard
        preview={preview}
        session={{
          status: "authenticated",
          fullName: "A",
          email: "a@b.vn",
          consentRequired: false,
        }}
        returnToPath={returnToPath}
        accepting
        nowMs={NOW}
      />,
    );
    expect(html).toContain("Đang chấp nhận…");
    expect(html).toContain('aria-busy="true"');
  });
});

describe("InvitationUnavailable", () => {
  it("lời mời hết hiệu lực có tiêu đề rõ, mã tham chiếu và lối về trang chủ", () => {
    const html = renderToStaticMarkup(
      <InvitationUnavailable
        error={{
          title: "x",
          message: "x",
          hint: "x",
          correlationId: "corr-inv",
          invalid: true,
        }}
        onRetry={() => undefined}
      />,
    );
    expect(html).toContain("Lời mời này không còn hiệu lực");
    expect(html).toContain("corr-inv");
    expect(html).toContain("Về trang chủ");
    expect(html).not.toContain("Khám phá cuộc thi");
  });

  it("lỗi mạng dùng ErrorAlert có nút thử lại", () => {
    const html = renderToStaticMarkup(
      <InvitationUnavailable
        error={{
          title: "Chưa mở được lời mời",
          message: "Không thể kết nối tới máy chủ.",
          hint: "Kiểm tra kết nối mạng.",
          correlationId: null,
          invalid: false,
        }}
        onRetry={() => undefined}
      />,
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain("Thử lại");
  });
});

describe("InvitationAccepted", () => {
  it("báo thành công bằng thẻ ui-pop và dẫn tới bước tiếp theo", () => {
    const html = renderToStaticMarkup(<InvitationAccepted preview={preview} />);
    expect(html).toContain("ui-pop");
    expect(html).toContain('role="status"');
    expect(html).toContain("Đã chấp nhận lời mời");
    expect(html).toContain('href="/judge/conflicts"');
  });
});
