import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import {
  ConsentCard,
  LoginLoadingCard,
  LoginSteps,
  SessionFailedCard,
  SignInCard,
  SignedInCard,
  SuspendedCard,
} from "./login-cards";
import { LoginScreen } from "./login-screen";
import { describeLoginError } from "./login-logic";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);
const noop = vi.fn();

describe("SignInCard", () => {
  it("mặc định có tiêu đề, nút Google và không có ô mật khẩu hay thông báo lỗi", () => {
    const markup = html(<SignInCard error={null} isRedirecting={false} onSignIn={noop} />);
    expect(markup).toContain("<h1");
    expect(markup).toContain("Đăng nhập với Google");
    expect(markup).not.toContain('type="password"');
    expect(markup).not.toContain('role="alert"');
    expect(markup).not.toContain("aria-busy");
  });

  it("chọn lối Giảng viên: đánh dấu đúng lối, giữ một nút Google và có hướng dẫn cho người được mời", () => {
    const markup = html(
      <SignInCard audience="lecturer" error={null} isRedirecting={false} onSignIn={noop} />,
    );
    expect(markup).toContain("Đăng nhập dành cho giảng viên");
    expect(markup).toMatch(/aria-current="page"[^>]*>Giảng viên</);
    expect(markup).toContain('href="/login?returnTo=%2Flecturer%2Flink"');
    expect(markup.match(/Đăng nhập với Google/g)).toHaveLength(1);
    expect(markup).toContain('href="/api/v1/auth/oidc/google/start?returnTo=%2Finvitations"');
  });

  it("đang chuyển hướng: nút đổi nhãn, aria-busy và khóa bấm lặp", () => {
    const markup = html(<SignInCard error={null} isRedirecting onSignIn={noop} />);
    expect(markup).toContain("Đang chuyển hướng sang Google…");
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('aria-disabled="true"');
  });

  it("email chưa xác minh: lỗi chặn kèm liên kết tài khoản Google", () => {
    const markup = html(
      <SignInCard
        error={describeLoginError("email_not_verified")}
        isRedirecting={false}
        onSignIn={noop}
      />,
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Email chưa được Google xác minh.");
    expect(markup).toContain('href="https://myaccount.google.com"');
    expect(markup).toContain('rel="noopener noreferrer"');
  });

  it("đăng nhập bị hủy: thông báo không chặn (role=status) và chỉ cách thử lại", () => {
    const markup = html(
      <SignInCard
        error={describeLoginError("access_denied")}
        isRedirecting={false}
        onSignIn={noop}
      />,
    );
    expect(markup).toContain('role="status"');
    expect(markup).not.toContain('role="alert"');
    expect(markup).toContain("Bạn đã hủy đăng nhập");
    expect(markup).not.toContain("Thử lại</button>");
  });

  it("phiên hết hạn khi chấp thuận: ưu tiên thông báo của API", () => {
    const markup = html(
      <SignInCard
        error={null}
        notice={{
          message: "Bạn chưa đăng nhập hoặc phiên đã hết hạn.",
          hint: "Đăng nhập lại.",
          correlationId: "cid-1",
        }}
        isRedirecting={false}
        onSignIn={noop}
      />,
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("phiên đã hết hạn");
    expect(markup).toContain("cid-1");
  });
});

describe("ConsentCard", () => {
  const markup = html(<ConsentCard isSubmitting={false} problem={null} onSubmit={noop} />);

  it("ba mục đích: mục bắt buộc chọn sẵn và khóa, hai mục còn lại chưa chọn", () => {
    const boxes = markup.match(/<input[^>]*type="checkbox"[^>]*>/g) ?? [];
    expect(boxes).toHaveLength(3);
    expect(boxes[0]).toContain("checked");
    expect(boxes[0]).toContain("disabled");
    for (const box of boxes.slice(1)) {
      expect(box).not.toContain("checked");
      expect(box).not.toContain("disabled");
    }
  });

  it("không hỏi mã số sinh viên ở lối Giảng viên", () => {
    const lecturer = html(
      <ConsentCard audience="lecturer" isSubmitting={false} problem={null} onSubmit={noop} />,
    );
    expect(lecturer).not.toContain("Mã số sinh viên");
    expect(lecturer.match(/type="checkbox"/g)).toHaveLength(2);
  });

  it("mỗi ô có nhãn, mô tả nối bằng aria-describedby, nhóm có legend", () => {
    expect(markup).toContain("<legend");
    expect((markup.match(/aria-describedby="/g) ?? []).length).toBe(3);
    expect(markup).toContain("Bắt buộc");
    expect(markup).toContain("Lưu tối đa 90 ngày");
  });

  it("có liên kết chính sách, nút đồng ý và dòng thu hồi", () => {
    expect(markup).toContain("Xem chính sách đầy đủ");
    expect(markup).toContain('href="/privacy"');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('type="submit"');
    expect(markup).toContain("Đồng ý và tiếp tục");
    expect(markup).toContain("Hồ sơ → Quyền dữ liệu");
  });

  it("đang gửi: nút busy và các ô bị khóa", () => {
    const busy = html(<ConsentCard isSubmitting problem={null} onSubmit={noop} />);
    expect(busy).toContain('aria-busy="true"');
    expect((busy.match(/disabled/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });

  it("lỗi từ API hiện kèm hướng dẫn và nút thử lại khi cần làm mới CSRF", () => {
    const failed = html(
      <ConsentCard
        isSubmitting={false}
        problem={{
          message: "Thiếu hoặc sai mã chống giả mạo yêu cầu.",
          hint: "Tải lại trang rồi thử lại.",
        }}
        onSubmit={noop}
        onRetry={noop}
      />,
    );
    expect(failed).toContain('role="alert"');
    expect(failed).toContain("Tải lại trang rồi thử lại.");
    expect(failed).toContain("Thử lại");
  });
});

describe("các thẻ trạng thái khác", () => {
  it("đình chỉ: liên kết tới trang xử lý vi phạm và khiếu nại", () => {
    const markup = html(<SuspendedCard />);
    expect(markup).toContain("Tài khoản đang bị đình chỉ");
    expect(markup).toContain("Bạn có thể xem quyết định đình chỉ và gửi khiếu nại tại");
    expect(markup).toContain('href="/me/appeals"');
    expect(markup).toContain("Xử lý vi phạm và khiếu nại");
  });

  it("đã đăng nhập: thông báo và liên kết dự phòng tới returnTo", () => {
    const markup = html(<SignedInCard returnTo="/feed" />);
    expect(markup).toContain("Bạn đã đăng nhập");
    expect(markup).toContain('href="/feed"');
  });

  it("đang tải có tiêu đề cho trình đọc và thông báo trạng thái", () => {
    const markup = html(<LoginLoadingCard />);
    expect(markup).toContain("Đang kiểm tra phiên đăng nhập");
    expect(markup).toContain('role="status"');
  });

  it("lỗi đọc phiên có nút Thử lại", () => {
    const markup = html(
      <SessionFailedCard
        problem={{
          message: "Không kết nối được tới máy chủ.",
          hint: "Kiểm tra kết nối mạng rồi thử lại.",
        }}
        onRetry={noop}
      />,
    );
    expect(markup).toContain("Thử lại");
  });

  it("thanh bước đánh dấu bước hiện tại bằng aria-current", () => {
    const markup = html(<LoginSteps current={2} />);
    expect(markup.match(/aria-current="step"/g)).toHaveLength(1);
    const items = [...markup.matchAll(/<li[^>]*>(.*?)<\/li>/g)].map(([, item = ""]) =>
      item.replace(/<[^>]*>/g, ""),
    );
    expect(items[0]).toMatch(/^1\. Đăng nhập/);
    expect(items[1]).toMatch(/^2\. Chấp thuận/);
  });
});

describe("LoginScreen", () => {
  it("lần vẽ đầu (chưa có phiên) hiện khung chờ, chưa hiện nút đăng nhập hay biểu mẫu", () => {
    const markup = html(<LoginScreen returnTo="/" />);
    expect(markup).toContain("Đang kiểm tra phiên đăng nhập");
    expect(markup).not.toContain("Đăng nhập với Google");
    expect(markup).not.toContain('type="checkbox"');
    expect(markup).toContain("Kết nối sinh viên Đại học Đà Nẵng");
  });

  it("lần vẽ đầu đã giữ chỗ cho dòng các bước nhưng chưa đánh dấu bước nào", () => {
    const markup = html(<LoginScreen returnTo="/" />);
    expect(markup).toContain('aria-label="Các bước"');
    expect(markup).not.toContain('aria-current="step"');
  });
});
