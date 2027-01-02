// Kiểm thử hiển thị ban đầu của trang Đơn vị tổ chức và Thành viên (render tĩnh).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { OrganizerUnitItem } from "@/lib/organizer/portal-client";

import { UnitEvidenceLink } from "./unit-evidence-link";
import { UnitMembersView } from "./unit-members-view";
import { UnitRegistrationView } from "./unit-registration-view";

const UNIVERSITIES = [{ id: "u-dut", code: "DUT", name: "ĐH Bách khoa" }];

function unit(overrides: Partial<OrganizerUnitItem>): OrganizerUnitItem {
  return {
    id: "unit-1",
    universityId: "u-dut",
    name: "CLB Tin học DUT",
    unitType: "CLUB",
    contactName: "Nguyễn Văn An",
    contactEmail: "btc@dut.udn.vn",
    evidenceUrl: "https://drive.google.com/x",
    status: "APPROVED",
    reviewNote: null,
    reviewedAt: null,
    createdAt: "2026-12-20T02:12:00.000Z",
    role: "LEAD",
    ...overrides,
  };
}

describe("UnitRegistrationView", () => {
  it("chưa có đơn vị thì hiện biểu mẫu ngay, không có nút tạo cuộc thi", () => {
    const html = renderToStaticMarkup(
      <UnitRegistrationView initialUniversities={UNIVERSITIES} initialUnits={[]} />,
    );
    expect(html).toContain(">Đăng ký đơn vị tổ chức</h1>");
    expect(html).toContain("Gửi đăng ký đơn vị");
    expect(html).toContain("Dán đường dẫn");
    expect(html).toContain('accept="application/pdf,image/png,image/jpeg,image/webp"');
    expect(html).toContain("ĐH Bách khoa (DUT)");
    expect(html).not.toContain("Tạo cuộc thi");
    expect(html).not.toContain("Đơn vị của tôi");
  });

  it("đã có đơn vị thì thẻ trạng thái lên đầu, biểu mẫu gập lại, không lộ mã nội bộ", () => {
    const html = renderToStaticMarkup(
      <UnitRegistrationView
        initialUniversities={UNIVERSITIES}
        initialUnits={[
          unit({ id: "a", status: "APPROVED" }),
          unit({
            id: "b",
            name: "Đoàn khoa CNTT",
            status: "NEEDS_INFO",
            unitType: "YOUTH_UNION",
            role: "COLLABORATOR",
            reviewNote: "Minh chứng cần có quyết định thành lập có dấu.",
          }),
          unit({ id: "c", name: "CLB Khởi nghiệp", status: "PENDING" }),
        ]}
        memberCounts={{ a: 4 }}
      />,
    );
    expect(html).toContain(">Đơn vị tổ chức</h1>");
    expect(html.indexOf("Đơn vị của tôi")).toBeGreaterThan(-1);
    expect(html).toContain("Đăng ký đơn vị mới");
    expect(html).not.toContain("Gửi đăng ký");
    expect(html).toContain("Thành viên (4)");
    // Tạo cuộc thi nằm trên thẻ đơn vị đã duyệt, không lặp lại ở đầu trang.
    expect(html.match(/href="\/organizer\/competitions\/new"/g)).toHaveLength(1);
    expect(html).not.toContain("Tạo cuộc thi mới");
    expect(html).toContain("Người thẩm định nhắn: </span>Minh chứng cần có");
    expect(html).toContain("Bổ sung hồ sơ");
    expect(html).toContain("Chờ thẩm định");
    expect(html).toContain("Cần bổ sung hồ sơ");
    expect(html).toContain("Bạn là Chủ trì");
    expect(html).toContain("Bạn là Cộng tác viên");
    expect(html).toContain("Gửi lúc 09:12 20/12/2026");
    expect(html).not.toMatch(/\b(LEAD|COLLABORATOR|CLUB|YOUTH_UNION|NEEDS_INFO)\b(?![^<]*")/);
  });

  it("hồ sơ đang chờ nói rõ đơn vị nào duyệt", () => {
    const render = (
      parentUnit: OrganizerUnitItem["parentUnit"],
      autoApproveAt: string | null = null,
    ) =>
      renderToStaticMarkup(
        <UnitRegistrationView
          initialUniversities={UNIVERSITIES}
          initialUnits={[unit({ status: "PENDING", parentUnit, autoApproveAt })]}
        />,
      );
    const parent = { id: "p", name: "Hội Sinh viên trường Bách khoa" };
    expect(render(parent, "2026-12-30T03:00:00.000Z")).toContain(
      "Đang chờ Hội Sinh viên trường Bách khoa duyệt. Nếu chưa có quyết định, hệ thống tự duyệt sau 10:00 30/12/2026",
    );
    expect(render(parent)).toContain("Hội Sinh viên trường Bách khoa đang bị tạm dừng");
    expect(render(null)).toContain("Hồ sơ chưa có đơn vị quản lý.");
  });

  it("chỉ Chủ trì của đơn vị đang hoạt động đổi được logo", () => {
    const render = (overrides: Partial<OrganizerUnitItem>) =>
      renderToStaticMarkup(
        <UnitRegistrationView
          initialUniversities={UNIVERSITIES}
          initialUnits={[unit(overrides)]}
        />,
      );
    const logoUrl = "/api/v1/organizer-units/unit-1/logo?v=1";
    expect(render({})).toContain("Thêm logo");
    expect(render({})).toContain('data-organizer-logo="school"');
    expect(render({ logoUrl })).toMatch(/Thay logo.*Gỡ logo/s);
    expect(render({ logoUrl })).toContain('data-organizer-logo="unit"');
    for (const overrides of [
      { role: "COLLABORATOR" as const },
      { status: "PENDING" as const },
      { suspendedAt: "2026-12-22T03:00:00.000Z", suspendedReason: "Kiểm tra" },
    ]) {
      expect(render({ logoUrl, ...overrides })).not.toContain("Thay logo");
    }
  });

  it("người thẩm định mở được minh chứng dạng tệp hoặc đường dẫn", () => {
    const evidenceFile = { name: "quyet-dinh.pdf", url: "/api/v1/organizer/units/u/evidence" };
    const link = (item: { evidenceUrl: string | null; evidenceFile: typeof evidenceFile | null }) =>
      renderToStaticMarkup(<UnitEvidenceLink unit={{ name: "CLB", ...item }} />);
    expect(link({ evidenceUrl: null, evidenceFile })).toContain(`href="${evidenceFile.url}"`);
    expect(link({ evidenceUrl: "https://a.test/x", evidenceFile: null })).toContain(
      'href="https://a.test/x"',
    );
    expect(link({ evidenceUrl: null, evidenceFile: null })).toBe("");
  });

  it("đơn vị bị tạm dừng hiện lý do và không còn nút tạo cuộc thi", () => {
    const html = renderToStaticMarkup(
      <UnitRegistrationView
        initialUniversities={UNIVERSITIES}
        initialUnits={[
          unit({ suspendedAt: "2026-12-22T03:00:00.000Z", suspendedReason: "Sai phạm quy chế" }),
        ]}
      />,
    );
    expect(html).toContain("Đang bị tạm dừng: </span>Sai phạm quy chế");
    expect(html).not.toContain("/organizer/competitions/new");
  });

  it("biểu mẫu chỉ có loại đơn vị tự đăng ký được", () => {
    const html = renderToStaticMarkup(
      <UnitRegistrationView initialUniversities={UNIVERSITIES} initialUnits={[]} />,
    );
    expect(html).toContain('value="YOUTH_UNION_BRANCH"');
    expect(html).not.toMatch(/value="(FACULTY|UNIVERSITY|EQUIVALENT_UNIT)"/);
  });

  it("nút gửi là CTA đen duy nhất, khóa kèm lý do khi còn ô bắt buộc trống", () => {
    const html = renderToStaticMarkup(
      <UnitRegistrationView initialUniversities={UNIVERSITIES} initialUnits={[]} />,
    );
    expect(html.match(/bg-cta text-white/g)).toHaveLength(1);
    expect(html).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*bg-cta/);
    expect(html).toContain("Điền đủ các ô có dấu * để gửi");
    expect(html).toContain("là bắt buộc.");
  });

  it("chỉ đơn vị đã duyệt mới có Thành viên và Tạo cuộc thi", () => {
    const html = renderToStaticMarkup(
      <UnitRegistrationView
        initialUniversities={UNIVERSITIES}
        initialUnits={[unit({ status: "PENDING" })]}
      />,
    );
    expect(html).not.toContain("Tạo cuộc thi");
    expect(html).not.toContain("/members");
  });
});

describe("UnitMembersView", () => {
  it("tiêu đề có tên đơn vị, liên kết quay lại và khung xương khi đang tải", () => {
    const html = renderToStaticMarkup(
      <UnitMembersView
        unitId="unit-1"
        currentUserId="me"
        unit={{ name: "CLB Tin học DUT", status: "APPROVED", viewerRole: "LEAD" }}
      />,
    );
    expect(html).toContain("Thành viên · CLB Tin học DUT</h1>");
    expect(html).toContain('href="/organizer/units/new"');
    expect(html).toContain("Đơn vị tổ chức");
    expect(html).toContain("Đang tải thành viên");
    expect(html).not.toContain("Chưa có thành viên");
  });

  it("thiếu thông tin đơn vị thì dùng tiêu đề chung", () => {
    const html = renderToStaticMarkup(<UnitMembersView unitId="unit-1" />);
    expect(html).toContain("Thành viên Ban tổ chức</h1>");
  });
});
