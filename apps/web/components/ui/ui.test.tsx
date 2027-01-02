// Kiểm cấu trúc HTML và thuộc tính tiếp cận của component nền (T-037). Màu, kích thước thật và axe
// kiểm trên trình duyệt ở e2e/design-system.spec.ts.
import { readFileSync } from "node:fs";

import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button } from "./button";
import { DataTable } from "./data-table";
import { SelectField } from "./select-field";
import { STATUS_DEFINITIONS, describeStatus } from "./status";
import { StatusBadge } from "./status-badge";
import { TextField } from "./text-field";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

describe("tokens.css", () => {
  it("bản trong app trùng nguồn docs/design/tokens.css", () => {
    const app = readFileSync(new URL("../../app/tokens.css", import.meta.url), "utf8");
    const docs = readFileSync(
      new URL("../../../../docs/design/tokens.css", import.meta.url),
      "utf8",
    );
    expect(app.replace(/\r\n/g, "\n")).toBe(docs.replace(/\r\n/g, "\n"));
  });
});

describe("Button", () => {
  it.each([
    ["null", null],
    ["false", false],
    ["chuỗi rỗng", ""],
  ])("disabledReason = %s không khóa nút và không thêm lý do trống", (_name, reason) => {
    const markup = html(<Button disabledReason={reason}>Lưu</Button>);
    expect(markup).not.toContain('disabled=""');
    expect(markup).not.toContain("aria-describedby");
  });

  it("nút nhỏ cao 32 px khi dùng chuột và 44×44 px trên thiết bị cảm ứng", () => {
    const markup = html(<Button size="sm">Xem</Button>);
    expect(markup).toContain("min-h-8");
    expect(markup).toContain("pointer-coarse:min-h-touch");
    expect(markup).toContain("pointer-coarse:min-w-touch");
  });

  it("mặc định là nút chính type=button, vùng bấm 44 px", () => {
    const markup = html(<Button>Lưu</Button>);
    expect(markup).toContain('type="button"');
    expect(markup).toContain("min-h-touch");
    expect(markup).toContain("bg-primary");
    expect(markup).not.toMatch(/<button[^>]* disabled=""/);
  });

  it("loading: giữ nhãn, aria-busy, khóa nhấn lặp bằng aria-disabled (vẫn giữ focus)", () => {
    const markup = html(<Button loading>Đang lưu</Button>);
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain('aria-disabled="true"');
    expect(markup).not.toMatch(/<button[^>]* disabled=""/);
    expect(markup).toContain("Đang lưu");
    expect(markup).toContain("animate-spin");
  });

  it("disabled luôn kèm lý do nối bằng aria-describedby", () => {
    const markup = html(<Button disabledReason="Cần ít nhất 2 trường.">Nộp</Button>);
    const describedBy = /aria-describedby="([^"]+)"/.exec(markup)?.[1];
    expect(describedBy).toBeDefined();
    expect(markup).toContain(`id="${describedBy}"`);
    expect(markup).toContain("Cần ít nhất 2 trường.");
    expect(markup).toMatch(/<button[^>]* disabled=""/);
  });

  it("nút nhỏ vẫn ≥ 24 px (min-h-8 = 32 px, min-w-target)", () => {
    const markup = html(<Button size="sm">Xem</Button>);
    expect(markup).toContain("min-h-8");
    expect(markup).toContain("min-w-target");
  });
});

describe("TextField", () => {
  it("nhãn nối với ô nhập, chữ 16 px, viền border-control", () => {
    const markup = html(<TextField label="Tên đội" id="team" />);
    expect(markup).toContain('for="team"');
    expect(markup).toContain('id="team"');
    expect(markup).toContain("text-base");
    expect(markup).toContain("border-border-control");
    expect(markup).not.toContain("aria-invalid");
  });

  it("lỗi: aria-invalid, aria-describedby trỏ tới thông báo, viền danger", () => {
    const markup = html(<TextField label="Mã mời" id="code" error="Mã gồm 6 ký tự." />);
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain('aria-describedby="code-error"');
    expect(markup).toContain('id="code-error"');
    expect(markup).toContain("border-danger");
  });

  it("không có lỗi hay bộ đếm thì không chừa hàng trống bên dưới ô", () => {
    const markup = html(<TextField label="Tìm" id="q" type="search" />);
    expect(markup).toMatch(/<input[^>]*\/><\/div>$/);
  });

  it("có maxLength thì hiện bộ đếm ký tự theo giá trị ban đầu", () => {
    const markup = html(
      <TextField label="Nhận định" id="s" hint="Một câu." maxLength={250} defaultValue="abc" />,
    );
    expect(markup).toContain('aria-describedby="s-hint s-counter"');
    expect(markup).toContain("3/250 ký tự");
  });

  it("ô bắt buộc dùng thuộc tính required, dấu * chỉ để nhìn", () => {
    const markup = html(<TextField label="Tên" required />);
    expect(markup).toMatch(/<input[^>]* required=""/);
    expect(markup).toContain('<span aria-hidden="true" class="text-danger"> *</span>');
  });

  it("hideCounter giữ giới hạn ký tự nhưng không hiện bộ đếm", () => {
    const markup = html(<TextField label="Tìm" id="t" maxLength={100} hideCounter />);
    expect(markup).toMatch(/<input[^>]* maxLength="100"/i);
    expect(markup).not.toContain("ký tự");
    expect(markup).not.toContain("aria-describedby");
  });

  it("ô do cha điều khiển: bộ đếm theo value hiện tại", () => {
    const markup = html(
      <TextField label="Nhận định" id="c" maxLength={300} value="abcde" onChange={() => {}} />,
    );
    expect(markup).toContain("5/300 ký tự");
  });

  it("giữ aria-describedby của nơi gọi", () => {
    const markup = html(<TextField label="Tên" id="n" aria-describedby="ngoai" error="Sai" />);
    expect(markup).toContain('aria-describedby="ngoai n-error"');
  });

  it.each([
    ["null", null],
    ["false", false],
    ["chuỗi rỗng", ""],
  ])("error và hint = %s: không báo lỗi, không thêm đoạn trống", (_name, empty) => {
    const markup = html(<TextField label="Tên" id="e" error={empty} hint={empty} />);
    expect(markup).not.toContain("aria-invalid");
    expect(markup).not.toContain("aria-describedby");
    expect(markup).not.toContain('id="e-error"');
    expect(markup).not.toContain('id="e-hint"');
    expect(markup).toContain("border-border-control");
  });
});

describe("SelectField", () => {
  it("nhãn nối với ô chọn, chữ 16 px, viền border-control", () => {
    const markup = html(
      <SelectField label="Sắp xếp" id="sort" defaultValue="desc">
        <option value="desc">Mới đăng trước</option>
        <option value="asc">Cũ trước</option>
      </SelectField>,
    );
    expect(markup).toContain('for="sort"');
    expect(markup).toContain('id="sort"');
    expect(markup).toContain("text-base");
    expect(markup).toContain("border-border-control");
    expect(markup).not.toContain("aria-invalid");
  });

  it("lỗi: aria-invalid, aria-describedby trỏ tới thông báo, viền danger", () => {
    const markup = html(
      <SelectField label="Giải thưởng" id="award" error="Chọn một giải thưởng.">
        <option value="">Chọn</option>
      </SelectField>,
    );
    expect(markup).toContain('aria-invalid="true"');
    expect(markup).toContain('aria-describedby="award-error"');
    expect(markup).toContain('id="award-error"');
    expect(markup).toContain("border-danger");
  });

  it("ô bắt buộc dùng thuộc tính required, dấu * chỉ để nhìn", () => {
    const markup = html(
      <SelectField label="Trạng thái" required>
        <option value="OPEN">Đang mở</option>
      </SelectField>,
    );
    expect(markup).toMatch(/<select[^>]* required=""/);
    expect(markup).toContain('<span aria-hidden="true" class="text-danger"> *</span>');
  });

  it("giữ aria-describedby của nơi gọi và ghép gợi ý", () => {
    const markup = html(
      <SelectField
        label="Trạng thái"
        id="st"
        hint="Áp dụng ngay."
        aria-describedby="ngoai"
        error="Sai"
      >
        <option value="OPEN">Đang mở</option>
      </SelectField>,
    );
    expect(markup).toContain('aria-describedby="ngoai st-hint st-error"');
  });

  it.each([
    ["null", null],
    ["false", false],
    ["chuỗi rỗng", ""],
  ])("error và hint = %s: không báo lỗi, không thêm đoạn trống", (_name, empty) => {
    const markup = html(
      <SelectField label="Sắp xếp" id="e" error={empty} hint={empty}>
        <option value="desc">Mới đăng trước</option>
      </SelectField>,
    );
    expect(markup).not.toContain("aria-invalid");
    expect(markup).not.toContain("aria-describedby");
    expect(markup).not.toContain('id="e-error"');
    expect(markup).not.toContain('id="e-hint"');
    expect(markup).toContain("border-border-control");
  });
});

describe("StatusBadge", () => {
  it.each([
    ["ELIGIBLE", "success"],
    ["RECRUITING", "warning"],
    ["SUSPENDED", "danger"],
    ["JUDGING", "info"],
    ["WITHDRAWN", "muted"],
  ])("%s thuộc nhóm %s", (status, tone) => {
    expect(describeStatus(status).tone).toBe(tone);
  });

  it("RECRUITING hiển thị đúng nhãn của đặc tả, kèm biểu tượng", () => {
    const markup = html(<StatusBadge status="RECRUITING" />);
    expect(markup).toContain("Đang tìm thêm thành viên");
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).toContain('data-tone="warning"');
  });

  it.each([
    ["ACTIVE", "success", "Đang kích hoạt"],
    ["INACTIVE", "muted", "Đã tắt"],
  ])("trạng thái tên miền %s hiển thị đúng nhãn và màu", (status, tone, label) => {
    const markup = html(<StatusBadge status={status} />);
    expect(markup).toContain(label);
    expect(markup).toContain(`data-tone="${tone}"`);
    expect(markup).toContain('aria-hidden="true"');
  });

  it("mã chưa khai báo hiển thị chính mã đó ở nhóm trung tính", () => {
    expect(describeStatus("SOMETHING_NEW")).toEqual({ tone: "muted", label: "SOMETHING_NEW" });
    expect(describeStatus("toString").tone).toBe("muted");
  });

  it("mọi mã trong design-system.md §6 đều có nhãn tiếng Việt", () => {
    for (const { label } of Object.values(STATUS_DEFINITIONS)) {
      expect(label).toMatch(/[a-zà-ỹ]/i);
      expect(label).not.toMatch(/^[A-Z_]+$/);
    }
    expect(Object.keys(STATUS_DEFINITIONS)).toHaveLength(36);
  });
});

describe("DataTable", () => {
  const columns = [
    { key: "name", header: "Đội", cell: (row: { id: string; name: string }) => row.name },
  ];

  it("có caption, th scope=col và bản thẻ cho màn hình hẹp", () => {
    const markup = html(
      <DataTable
        caption="Danh sách đội"
        columns={columns}
        rows={[{ id: "1", name: "Đà Nẵng Xanh" }]}
        rowKey={(row) => row.id}
      />,
    );
    expect(markup).toContain("<caption");
    expect(markup).toContain('scope="col"');
    expect(markup).toContain("sticky top-0");
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain('aria-label="Danh sách đội"');
    expect(markup).toContain("md:hidden");
  });

  it("không có hàng thì hiện thông báo trống, không dựng bảng", () => {
    const markup = html(
      <DataTable
        caption="Đội bị loại"
        columns={columns}
        rows={[]}
        rowKey={(row) => row.id}
        empty="Chưa có đội nào."
      />,
    );
    expect(markup).not.toContain("<table");
    expect(markup).toContain("Chưa có đội nào.");
  });
});
