import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ErrorAlert } from "@/components/ui/error-alert";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";

import { CompetitionCard } from "./competition-card";
import {
  DEFAULT_PORTAL_FILTERS,
  buildCompetitionsApiUrl,
  buildPortalSearchParams,
  formatDateTimeGmt7,
  formatInterSchoolText,
  parseApiErrorResponse,
  parsePortalFilters,
  type CompetitionCardItem,
} from "./portal-model";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const SAMPLE_COMPETITION: CompetitionCardItem = {
  id: "01940000-0000-7000-8000-000000000001",
  slug: "ud-hackathon-2026",
  title: "UD Hackathon 2026 — Giải pháp Đô thị Xanh",
  template: "HACKATHON_48H",
  status: "PUBLISHED",
  field: "AI & Data",
  registrationDeadline: "2026-12-18T12:00:00.000Z",
  interSchoolRequirement: {
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
  },
  nextDropSessionAt: "2026-12-17T13:00:00.000Z",
  organizerUnit: {
    id: "01940000-0000-7000-8000-000000000010",
    name: "CLB IT DUT",
    unitType: "CLUB",
    university: {
      id: "01940000-0000-7000-8000-000000000020",
      code: "DUT",
      name: "Trường Đại học Bách khoa - ĐHĐN",
    },
  },
};

describe("portal-model (bộ lọc, URL sync, định dạng GMT+7 và lỗi API)", () => {
  it("parsePortalFilters đọc đúng tham số hợp lệ và bỏ qua giá trị không hợp lệ như DRAFT", () => {
    const parsed = parsePortalFilters(
      new URLSearchParams({
        keyword: "  Hackathon ",
        status: "PUBLISHED",
        organizerUnitId: "01940000-0000-7000-8000-000000000010",
        field: "AI & Data",
        sort: "title,asc",
        page: "2",
        size: "10",
        view: "table",
      }),
    );

    expect(parsed).toEqual({
      keyword: "Hackathon",
      status: "PUBLISHED",
      organizerUnitId: "01940000-0000-7000-8000-000000000010",
      field: "AI & Data",
      sort: "title,asc",
      page: 2,
      size: 10,
      view: "table",
    });

    const invalid = parsePortalFilters(
      new URLSearchParams({
        status: "DRAFT",
        organizerUnitId: "not-a-uuid",
        sort: "unknown,asc",
        page: "0",
        size: "999",
      }),
    );
    expect(invalid).toEqual(DEFAULT_PORTAL_FILTERS);
  });

  it("buildPortalSearchParams và buildCompetitionsApiUrl đồng bộ đúng query params", () => {
    const filters = {
      ...DEFAULT_PORTAL_FILTERS,
      keyword: "Khởi nghiệp",
      status: "JUDGING" as const,
      page: 3,
      size: 10,
    };

    const urlParams = buildPortalSearchParams(filters);
    expect(urlParams.toString()).toBe(
      "keyword=Kh%E1%BB%9Fi+nghi%E1%BB%87p&status=JUDGING&page=3&size=10",
    );

    const apiUrl = buildCompetitionsApiUrl(filters);
    expect(apiUrl).toContain("/api/v1/competitions?");
    expect(apiUrl).toContain("page=3");
    expect(apiUrl).toContain("size=10");
    expect(apiUrl).toContain("status=JUDGING");
  });

  it("formatInterSchoolText và formatDateTimeGmt7 định dạng đúng tiếng Việt và múi giờ GMT+7", () => {
    expect(formatInterSchoolText({ minTeamSize: 3, maxTeamSize: 5, minUniversities: 2 })).toBe(
      "Bắt buộc ≥ 2 trường · Quy mô 3–5 thành viên",
    );
    expect(formatInterSchoolText({ minTeamSize: 4, maxTeamSize: 4, minUniversities: 1 })).toBe(
      "Không bắt buộc liên trường · Quy mô 4 thành viên",
    );

    const gmt7 = formatDateTimeGmt7("2026-12-17T13:00:00.000Z");
    expect(gmt7).toContain("20:00");
    expect(gmt7).toContain("17/12/2026");
    expect(gmt7).toContain("GMT+7");
    expect(formatDateTimeGmt7(null)).toBeNull();
  });

  it("parseApiErrorResponse trích xuất message, hint và correlationId từ phản hồi lỗi", () => {
    const info = parseApiErrorResponse(503, {
      error: {
        message: "Dịch vụ tạm bận.",
        hint: "Thử lại sau 1 phút.",
        correlationId: "corr-xyz",
      },
    });
    expect(info).toEqual({
      message: "Dịch vụ tạm bận.",
      hint: "Thử lại sau 1 phút.",
      correlationId: "corr-xyz",
    });
  });
});

describe("CompetitionCard (SC-01)", () => {
  it("hiển thị đủ 4 chỉ số, đơn vị tổ chức, nhãn trạng thái và cảnh báo < 72 giờ có biểu tượng đồng hồ + chữ Còn", () => {
    // Còn 36 giờ (< 72 giờ) => phải chuyển sắc thái cảnh báo warning + SVG clock + chữ "Còn"
    const serverTime = "2026-12-17T00:00:00.000Z";
    const markup = html(
      <CompetitionCard competition={SAMPLE_COMPETITION} serverTime={serverTime} />,
    );

    // 1. Tên cuộc thi là link tới /competitions/[slug]
    expect(markup).toContain('href="/competitions/ud-hackathon-2026"');
    expect(markup).toContain(SAMPLE_COMPETITION.title);

    // 2. Đồng hồ đếm ngược < 72 giờ: warning + SVG clock + chữ "Còn" + aria-live="polite"
    expect(markup).toContain('data-tone="warning"');
    expect(markup).toContain("<svg");
    expect(markup).toContain("Còn");
    expect(markup).toContain("Dưới 72 giờ");
    expect(markup).toContain('aria-live="polite"');

    // 3. Yêu cầu liên trường & quy mô đội
    expect(markup).toContain("Bắt buộc ≥ 2 trường · Quy mô 3–5 thành viên");

    // 4. Giờ Phiên ghép đội kế tiếp theo GMT+7
    expect(markup).toContain("Phiên ghép đội kế tiếp:");
    expect(markup).toContain("20:00");
    expect(markup).toContain("GMT+7");

    // Đơn vị tổ chức và nhãn trạng thái tiếng Việt
    expect(markup).toContain("DUT");
    expect(markup).toContain("CLB IT DUT");
    expect(markup).toContain("Đang mở đăng ký");
  });

  it("khi còn trên 72 giờ thì đồng hồ ở trạng thái normal kèm mốc hạn nộp GMT+7", () => {
    const serverTime = "2026-12-10T00:00:00.000Z";
    const markup = html(
      <CompetitionCard competition={SAMPLE_COMPETITION} serverTime={serverTime} />,
    );

    expect(markup).toContain('data-tone="normal"');
    expect(markup).toContain("Còn");
    expect(markup).toContain("Hạn:");
    expect(markup).toContain("GMT+7");
  });
});

describe("Các trạng thái đang tải / trống / lỗi của SC-01", () => {
  it("LoadingSkeleton hiển thị đúng 3 thẻ skeleton khi đang tải", () => {
    const markup = html(
      <LoadingSkeleton variant="card" count={3} label="Đang tải danh sách cuộc thi" />,
    );
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-busy="true"');
    const cardCount = (markup.match(/rounded-lg border border-border bg-surface p-5/g) ?? [])
      .length;
    expect(cardCount).toBe(3);
  });

  it("EmptyState hiển thị thông báo trống và nút Xóa bộ lọc", () => {
    const markup = html(
      <EmptyState
        title="Chưa có cuộc thi phù hợp bộ lọc"
        description="Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ cuộc thi đang mở."
        action={<button type="button">Xóa bộ lọc</button>}
      />,
    );
    expect(markup).toContain("Chưa có cuộc thi phù hợp bộ lọc");
    expect(markup).toContain("Xóa bộ lọc");
  });

  it("ErrorAlert hiển thị hướng dẫn và nút Thử lại khi lỗi", () => {
    const markup = html(
      <ErrorAlert
        title="Không tải được danh sách cuộc thi"
        message="Dịch vụ tạm bận."
        hint="Kiểm tra kết nối mạng rồi bấm Thử lại."
        onRetry={() => {}}
      />,
    );
    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Không tải được danh sách cuộc thi");
    expect(markup).toContain("Kiểm tra kết nối mạng rồi bấm Thử lại.");
    expect(markup).toContain("Thử lại");
  });
});
