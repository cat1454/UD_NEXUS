import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  InvitationAccepted,
  InvitationAcceptView,
  InvitationCard,
  InvitationUnavailable,
} from "./invitation-accept-view";
import { accountInitial, describeExpiry, invitationBadgeLabel } from "./invitation-display";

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
  it("ghi hạn kèm GMT+7, thời gian còn lại bằng chữ Còn và chuyển vàng dưới 72 giờ", () => {
    expect(describeExpiry(preview.expiresAt, NOW)).toEqual({
      label: "23:59, 27/12/2026 (GMT+7)",
      timeLeft: "Còn 7 ngày",
      tone: "normal",
    });
    expect(describeExpiry("2026-12-22T15:00:00.000Z", NOW)).toMatchObject({
      timeLeft: "Còn 2 ngày",
      tone: "warning",
    });
    expect(describeExpiry("2026-12-20T15:00:00.000Z", NOW).timeLeft).toBe("Còn 10 giờ");
    expect(describeExpiry("2026-12-20T05:30:00.000Z", NOW).timeLeft).toBe("Còn 30 phút");
    expect(describeExpiry("2026-12-19T05:00:00.000Z", NOW).tone).toBe("expired");
    expect(describeExpiry("không phải ngày", NOW).timeLeft).toBeNull();
    expect(invitationBadgeLabel("JUDGE")).toBe("Lời mời làm giám khảo");
  });

  it("lấy chữ cái đầu của tên gọi cho ô tài khoản", () => {
    expect(accountInitial("Lê Văn Cường", "x@y.vn")).toBe("C");
    expect(accountInitial("  ", "an@dut.udn.vn")).toBe("A");
    expect(accountInitial("", "")).toBe("?");
  });
});

describe("InvitationAcceptView", () => {
  it("hiện khung xương cùng bố cục thẻ lời mời trong lúc kiểm tra", () => {
    const html = renderToStaticMarkup(<InvitationAcceptView token="tok-123" />);
    expect(html).toContain("Đang kiểm tra lời mời");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("max-w-xl");
    expect(html).toContain("motion-reduce:animate-none");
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
    expect(html).toContain("23:59, 27/12/2026 (GMT+7)");
    expect(html).toContain("Còn 7 ngày");
    expect(html).toContain("khai báo xung đột lợi ích");
    expect(html).not.toContain("text-xs");
    // Nhãn loại lời mời là thẻ phân loại xám, không dùng màu xanh của huy hiệu.
    expect(html).not.toContain("bg-info-subtle px-2");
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
    expect(html).toContain("Đang đăng nhập bằng");
    expect(html).toContain(">C</span>");
    expect(html).toContain("Chấp nhận lời mời");
    // Chỉ một nút đen duy nhất trên màn.
    expect(html.match(/bg-cta text-white/g)).toHaveLength(1);
    expect(html).not.toContain("text-xs");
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

  it("tài khoản cần đồng ý xử lý dữ liệu thì dẫn đi hoàn tất, không hiện nút chấp nhận", () => {
    const html = renderToStaticMarkup(
      <InvitationCard
        preview={{ ...preview, expiresAt: "2026-12-21T05:00:00.000Z" }}
        session={{
          status: "authenticated",
          fullName: "A",
          email: "a@b.vn",
          consentRequired: true,
        }}
        returnToPath={returnToPath}
        nowMs={NOW}
      />,
    );
    expect(html).toContain("Hoàn tất chấp thuận và quay lại");
    expect(html).not.toContain("Chấp nhận lời mời<");
    expect(html).toContain("Còn 1 ngày");
    expect(html).toContain("text-warning");
  });
});

describe("InvitationUnavailable", () => {
  it("lời mời hết hiệu lực có tiêu đề rõ, lối về trang chủ và không hiện mã tham chiếu", () => {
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
    expect(html).not.toContain("corr-inv");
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
