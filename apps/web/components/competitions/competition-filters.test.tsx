// Cột lọc của Cổng cuộc thi: chỉ hiện lựa chọn đang có cuộc thi, gỡ được từng điều kiện.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { CompetitionFacets } from "@/lib/competitions/portal-facets";

import { CompetitionFilters } from "./competition-filters";
import { DEFAULT_PORTAL_FILTERS, type CompetitionPortalFilters } from "./portal-model";

const FACETS: CompetitionFacets = {
  units: Array.from({ length: 8 }, (_, index) => ({
    id: `unit-${index}`,
    name: `Đơn vị số ${index}`,
    universityCode: "DUT",
    logoUrl: null,
    count: 8 - index,
  })),
  fields: [{ value: "AI & Data", count: 5 }],
  closingSoon: 2,
  singleSchool: 0,
  hasDropSession: 1,
};

const render = (patch: Partial<CompetitionPortalFilters> = {}) =>
  renderToStaticMarkup(
    <CompetitionFilters
      filters={{ ...DEFAULT_PORTAL_FILTERS, ...patch }}
      facets={FACETS}
      onChange={() => undefined}
      onReset={() => undefined}
    />,
  );

describe("CompetitionFilters", () => {
  it("ẩn chọn nhanh không có cuộc thi nào và thu gọn danh sách đơn vị dài", () => {
    const html = render();
    expect(html).toContain("Hết hạn trong 7 ngày");
    expect(html).not.toContain("Đội một trường thi được");
    expect(html).toContain("Đơn vị số 5");
    expect(html).not.toContain("Đơn vị số 7");
    expect(html).toContain("Xem thêm 2");
    expect(html).not.toContain("Xóa bộ lọc");
  });

  it("mục đang chọn luôn hiện và có nút gỡ riêng", () => {
    const html = render({ organizerUnitId: "unit-7", field: "ai & data", singleSchool: true });
    expect(html.match(/Bỏ điều kiện/g)).toHaveLength(3);
    expect(html.match(/Đơn vị số 7/g)).toHaveLength(2);
    expect(html).toContain("Đội một trường thi được");
    expect(html).toContain("Xóa bộ lọc");
  });

  it("cuộc thi đã tổ chức không có nhóm chọn nhanh", () => {
    expect(render({ phase: "PAST" })).not.toContain("Chọn nhanh");
  });
});
