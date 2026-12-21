// Kiểm thử hiển thị ban đầu của trang Thẩm định và Tên miền email (render tĩnh, không chạy effect).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AdminEmailDomainsView } from "./admin-email-domains-view";
import { AdminUnitsView } from "./admin-units-view";
import { FeedbackNote } from "./feedback-note";
import { FilterChips } from "./filter-chips";

describe("AdminUnitsView", () => {
  it("có tablist thật với tab, aria-controls và tabpanel", () => {
    const html = renderToStaticMarkup(<AdminUnitsView />);
    expect(html).toContain("<h1");
    expect(html).toContain(">Thẩm định</h1>");
    expect(html).toContain('role="tablist"');
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*aria-controls="[^"]+"/);
    // Tên tab lấy từ chữ hiển thị (không dùng aria-label khác chữ, axe label-content-name-mismatch).
    expect(html).toMatch(/role="tab"[^>]*>Hồ sơ đơn vị</);
    expect(html).not.toContain('aria-label="Hồ sơ đơn vị');
  });

  it("không có huy hiệu xanh hay chữ 12 px, thẻ và bộ lọc bo 8 px", () => {
    const html = renderToStaticMarkup(<AdminUnitsView />);
    expect(html).not.toContain("text-xs");
    expect(html).toContain("rounded-md border border-border bg-surface p-4 shadow-sm");
    expect(html).not.toMatch(/bg-primary-subtle[^"]*text-primary"/);
  });

  it("mở thẳng tab sinh viên thì hiện khung xương, không nháy câu trống", () => {
    const html = renderToStaticMarkup(<AdminUnitsView initialTab="students" />);
    expect(html).toContain("Đang tải tài khoản sinh viên");
    expect(html).not.toContain("Không còn tài khoản chờ xác minh");
    expect(html).toContain("Tìm theo tên, email hoặc MSSV");
  });

  it("lọc trạng thái hồ sơ bằng chip", () => {
    const html = renderToStaticMarkup(<AdminUnitsView />);
    expect(html).toContain("<legend");
    expect(html).toContain("Trạng thái hồ sơ");
    expect(html).toMatch(/aria-pressed="true"[^>]*>.*Chờ thẩm định/);
    expect(html).toContain("Cần bổ sung hồ sơ");
    expect(html).not.toContain('<select id="" ');
  });
});

describe("AdminEmailDomainsView", () => {
  it("tiêu đề khớp menu, không có chữ kỹ thuật và không còn ô tích bật/tắt", () => {
    const html = renderToStaticMarkup(<AdminEmailDomainsView />);
    expect(html).toContain(">Tên miền email</h1>");
    expect(html).toContain("Đang bật");
    expect(html).toContain("Đã tắt");
    expect(html).toContain("Đăng nhập bằng");
    expect(html).not.toMatch(/OIDC|OTP|Entra|Tenant|v1\.0/);
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain("Đang tải tên miền");
  });

  it("nói trước điều gì xảy ra khi tắt tên miền, không dùng chữ 12 px", () => {
    const html = renderToStaticMarkup(<AdminEmailDomainsView />);
    expect(html).toContain("không còn được tự xác thực");
    expect(html).toContain("không ai bị đăng xuất");
    expect(html).not.toContain("text-xs");
    expect(html).toContain("rounded-md border border-border bg-surface p-4 shadow-sm");
    expect(html).not.toMatch(/\b(w|grid-cols)-\[/);
  });
});

describe("FilterChips và FeedbackNote", () => {
  it("chip là nút có aria-pressed trong fieldset", () => {
    const html = renderToStaticMarkup(
      <FilterChips
        legend="Trạng thái"
        options={[
          { value: "a", label: "A" },
          { value: "", label: "Tất cả" },
        ]}
        value=""
        onChange={() => undefined}
      />,
    );
    expect(html).toContain("<fieldset");
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-pressed="true"');
  });

  it("chip có thể kèm số đếm xám trung tính, không dùng màu huy hiệu", () => {
    const html = renderToStaticMarkup(
      <FilterChips
        legend="Trạng thái hồ sơ"
        options={[
          { value: "PENDING", label: "Chờ thẩm định", count: 3 },
          { value: "", label: "Tất cả" },
        ]}
        value="PENDING"
        onChange={() => undefined}
      />,
    );
    expect(html).toMatch(/data-chip-count=""[^>]*>3<\/span>/);
    expect(html.match(/data-chip-count/g)).toHaveLength(1);
    expect(html).not.toMatch(/warning|success|danger/);
  });

  it("thông báo kết quả là role=status, có hiệu ứng và nút đóng", () => {
    const html = renderToStaticMarkup(
      <FeedbackNote onDismiss={() => undefined}>Đã duyệt</FeedbackNote>,
    );
    expect(html).toContain('role="status"');
    expect(html).toContain("ui-pop");
    expect(html).toContain('aria-label="Đóng thông báo"');
  });
});
