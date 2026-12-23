import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CompetitionCreateForm } from "./competition-create-form";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

describe("CompetitionCreateForm", () => {
  it("renders the six-step creation flow without duplicating AppShell main or navigation", () => {
    const html = renderToStaticMarkup(
      <CompetitionCreateForm
        units={[
          {
            id: "019b2f7a-7c50-7000-8000-000000000001",
            name: "Đoàn Thanh niên ĐH Bách khoa",
            status: "APPROVED",
          },
        ]}
      />,
    );
    expect(html).toContain("Tạo cuộc thi mới");
    expect(html).toContain("Các bước tạo cuộc thi");
    expect(html).toContain("4. Tiêu chí chấm");
    expect(html).toContain("5. Phiên ghép đội");
    expect(html).toContain("6. Xem lại");
    expect(html).toContain("Chọn đơn vị đã được duyệt");
    expect(html).toContain("Tiếp: Thông tin");
    expect(html).not.toContain("<main");
    expect(html).not.toContain("<aside");
    expect(html).not.toContain("Điều hướng Ban Tổ Chức");
  });

  it("chỉ liệt kê đơn vị mà người dùng là Chủ trì và nói rõ lý do với Cộng tác viên", () => {
    const unit = { id: "019b2f7a-7c50-7000-8000-000000000001", name: "CLB A", status: "APPROVED" };
    const collaborator = renderToStaticMarkup(
      <CompetitionCreateForm units={[{ ...unit, role: "COLLABORATOR" }]} />,
    );
    expect(collaborator).not.toContain("CLB A");
    expect(collaborator).toContain("Chỉ Chủ trì đơn vị tạo được cuộc thi.");
    const lead = renderToStaticMarkup(
      <CompetitionCreateForm units={[{ ...unit, role: "LEAD" }]} />,
    );
    expect(lead).toContain("CLB A");
  });
});
