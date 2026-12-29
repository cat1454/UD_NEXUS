// Kiểm thử cấu trúc HTML, 5 khối nội dung, trạng thái 404/loading và 2 nút đăng ký (Khách vs Đã đăng nhập)
// cho màn hình Chi tiết cuộc thi (SC-02, T-042).
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import type { CompetitionDetailData } from "./detail-view-models";

import { CompetitionDetailSkeleton } from "./competition-detail-skeleton";
import { CompetitionDetailView } from "./competition-detail-view";

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

const SAMPLE_COMPETITION: CompetitionDetailData = {
  id: "0194b4d2-8a4f-7b20-9a10-000000000401",
  slug: "ud-hackathon-2026",
  title: "UD Hackathon 2026",
  template: "HACKATHON_48H",
  status: "PUBLISHED",
  field: "AI & Data",
  registrationDeadline: "2026-12-25T16:59:00.000Z",
  interSchoolRequirement: {
    minTeamSize: 3,
    maxTeamSize: 5,
    minUniversities: 2,
  },
  eligibilitySummary: "Sinh viên chính quy các trường thành viên ĐHĐN.",
  contactEmail: "btc@dut.udn.vn",
  prizeStructure: "Giải Nhất: 15.000.000đ\nGiải Nhì: 8.000.000đ",
  rulesFileUrl: "/api/v1/competitions/ud-hackathon-2026/rules-file",
  organizerUnit: {
    id: "0194b4d2-8a4f-7b20-9a10-000000000501",
    name: "CLB IT DUT",
    unitType: "CLUB",
    university: {
      id: "0194b4d2-8a4f-7b20-9a10-000000000202",
      code: "DUT",
      name: "Trường Đại học Bách khoa - ĐHĐN",
    },
  },
  rounds: [
    {
      id: "0194b4d2-8a4f-7b20-9a10-000000000602",
      seq: 2,
      name: "Chung kết 48 giờ",
      status: "UPCOMING",
      opensAt: "2027-01-10T01:00:00.000Z",
      submissionDeadline: "2027-01-12T01:00:00.000Z",
      extensionCount: 0,
      judgingDeadline: null,
      mentoringEnabled: true,
      mentorSessionsPerTeam: 2,
      resultsPublishAt: null,
      resultsPublishedAt: null,
    },
    {
      id: "0194b4d2-8a4f-7b20-9a10-000000000601",
      seq: 1,
      name: "Vòng Ý tưởng",
      status: "OPEN",
      opensAt: "2026-12-18T01:00:00.000Z",
      submissionDeadline: "2026-12-28T16:59:00.000Z",
      extensionCount: 0,
      judgingDeadline: null,
      mentoringEnabled: false,
      mentorSessionsPerTeam: null,
      resultsPublishAt: null,
      resultsPublishedAt: null,
    },
  ],
  rubricCriteria: [
    {
      id: "0194b4d2-8a4f-7b20-9a10-000000000701",
      name: "Tính sáng tạo & Ứng dụng",
      description: "Giải quyết bài toán thực tế tại Đà Nẵng.",
      tieBreakPriority: 1,
      displayOrder: 1,
    },
  ],
  dropSessions: [
    {
      id: "0194b4d2-8a4f-7b20-9a10-000000000801",
      startsAt: "2026-12-22T13:00:00.000Z",
      batch: 0,
      status: "SCHEDULED",
    },
  ],
};

const REFERENCE_NOW_MS = Date.parse("2026-12-20T10:00:00.000Z");

describe("CompetitionDetailView (SC-02)", () => {
  it("hiển thị đủ 4 hạng mục tóm lược, dòng thời gian vòng thi, thể lệ thu gọn và lịch Phiên ghép đội", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialAuthenticated={false}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    // 4 hạng mục cốt lõi
    expect(markup).toContain("Hạn đăng ký");
    expect(markup).toContain("(GMT+7)");
    expect(markup).toContain("Quy mô đội");
    expect(markup).toContain("3–5 thành viên");
    expect(markup).toContain("Yêu cầu cuộc thi");
    expect(markup).not.toContain("(QT3)");
    expect(markup).toContain("Tối thiểu 2 trường Đại học Đà Nẵng");
    expect(markup).toContain("AI &amp; Data");
    expect(markup).toContain("CLB IT DUT");

    // Bục giải thưởng đứng trước các giai đoạn thi
    expect(markup).toContain("Cơ cấu giải thưởng");
    expect(markup).toContain('data-podium-rank="1"');
    expect(markup.indexOf("Cơ cấu giải thưởng")).toBeLessThan(markup.indexOf("Các giai đoạn thi"));

    // Dòng thời gian vòng thi theo seq tăng dần
    expect(markup).toContain("Vòng 1");
    expect(markup).toContain("Vòng Ý tưởng");
    expect(markup).toContain("Vòng 2");
    expect(markup).toContain("Chung kết 48 giờ");
    expect(markup.indexOf("Vòng 1")).toBeLessThan(markup.indexOf("Vòng 2"));

    // Thể lệ PDF mặc định thu gọn + link tải API-18
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("Mở rộng");
    expect(markup).toContain('href="/api/v1/competitions/ud-hackathon-2026/rules-file"');

    // Lịch Phiên ghép đội
    expect(markup).toContain("Phiên chính thức");
    expect(markup).not.toContain("Đã lên lịch");
  });

  it("xử lý gọn khi chưa có file thể lệ PDF và khi lịch Phiên ghép đội trống", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialAuthenticated={false}
        initialCompetition={{
          ...SAMPLE_COMPETITION,
          rulesFileUrl: null,
          rounds: [],
          dropSessions: [],
        }}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain("Chưa có tệp thể lệ PDF.");
    expect(markup).not.toContain("/rules-file");
    expect(markup).toContain("Chưa có lịch vòng thi.");
    expect(markup).toContain("Ban tổ chức");
    expect(markup).toContain("Chưa có phiên ghép đội sắp tới");
  });

  it("hiển thị trang 404 'Không tìm thấy nội dung' kèm nút quay lại /competitions", () => {
    const markup = html(<CompetitionDetailView slug="not-found-slug" initialStatus="not-found" />);

    expect(markup).toContain("Không tìm thấy nội dung");
    expect(markup).toContain('href="/competitions"');
    expect(markup).toContain("Quay lại danh sách cuộc thi");
  });

  it("hiển thị skeleton khớp bố cục khi đang tải", () => {
    const markup = html(<CompetitionDetailSkeleton />);
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-busy="true"');
    expect(markup).toContain("Đang tải chi tiết cuộc thi");
  });

  it("phân biệt 2 nút đăng ký giữa Khách (mở modal) và Đã đăng nhập (link sang /teams/new và /drop)", () => {
    const guestMarkup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialAuthenticated={false}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(guestMarkup).toContain("<button");
    expect(guestMarkup).toContain("Đã có đội");
    expect(guestMarkup).toContain("Đăng ký ghép đội");
    expect(guestMarkup).not.toContain('href="/teams/new');

    const authMarkup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialAuthenticated={true}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(authMarkup).toContain(`href="/teams/new?competitionId=${SAMPLE_COMPETITION.id}"`);
    expect(authMarkup).toContain(`href="/drop?competitionId=${SAMPLE_COMPETITION.id}"`);
  });

  it("PUBLISHED còn hạn hiện nhãn 'Đã công bố', không hiện 'Đang mở đăng ký' và mở CTA", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialAuthenticated={true}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(markup).toContain("Đã công bố");
    expect(markup).not.toContain("Đang mở đăng ký");
    expect(markup).not.toContain('disabled=""');
    expect(markup).toContain('aria-live="polite"');
  });

  it("PUBLISHED quá hạn: hiện 'Đã hết hạn', khóa cả 2 CTA (cả khách và sinh viên) kèm lý do", () => {
    for (const authenticated of [false, true]) {
      const markup = html(
        <CompetitionDetailView
          slug={SAMPLE_COMPETITION.slug}
          initialAuthenticated={authenticated}
          initialCompetition={SAMPLE_COMPETITION}
          referenceNowMs={Date.parse(SAMPLE_COMPETITION.registrationDeadline) + 1000}
        />,
      );
      expect(markup).toContain(">Đã hết hạn đăng ký</span>");
      expect(markup).toMatch(/data-testid="deadline-countdown"[^>]*><\/span>/);
      expect(markup).not.toContain("Đang mở đăng ký");
      expect(markup).not.toContain("/teams/new");
      expect(markup).not.toContain("/drop?");
      expect(markup.match(/disabled=""/g)?.length).toBe(2);
      expect(markup.match(/data-testid="registration-note"/g)?.length).toBe(1);
    }
  });

  it("mọi trạng thái khác PUBLISHED đều khóa CTA dù hạn đăng ký còn xa", () => {
    for (const status of [
      "DRAFT",
      "JUDGING",
      "RESULTS_STAGED",
      "RESULTS_PUBLISHED",
      "ARCHIVED",
    ] as const) {
      const markup = html(
        <CompetitionDetailView
          slug={SAMPLE_COMPETITION.slug}
          initialAuthenticated={true}
          initialCompetition={{ ...SAMPLE_COMPETITION, status }}
          referenceNowMs={REFERENCE_NOW_MS}
        />,
      );
      expect(markup, status).not.toContain("/teams/new");
      expect(markup.match(/disabled=""/g)?.length, status).toBe(2);
      expect(markup.match(/data-testid="registration-note"/g)?.length, status).toBe(1);
      expect(markup, status).not.toContain("Dưới 72 giờ");
      expect(markup, status).toMatch(/data-testid="deadline-countdown"[^>]*><\/span>/);
    }
  });

  it("phân biệt 3 nhóm CTA: Khách, Sinh viên hợp lệ, và Tài khoản không phù hợp (STAFF / bị đình chỉ)", () => {
    const staffMarkup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="ineligible-role"
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(staffMarkup).not.toContain("/teams/new");
    expect(staffMarkup).not.toContain("/drop?");
    expect(staffMarkup.match(/disabled=""/g)?.length).toBe(2);
    expect(staffMarkup).toContain("Chỉ tài khoản sinh viên");

    const suspendedMarkup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="suspended"
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(suspendedMarkup).not.toContain("/teams/new");
    expect(suspendedMarkup).not.toContain("/drop?");
    expect(suspendedMarkup.match(/disabled=""/g)?.length).toBe(2);
    expect(suspendedMarkup).toContain("đình chỉ");
  });

  it("ẩn nhắc vuốt ngang khi không có vòng thi và ẩn gợi ý tự lập đội khi đã đóng đăng ký", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="eligible-student"
        initialCompetition={{
          ...SAMPLE_COMPETITION,
          status: "JUDGING",
          registrationDeadline: new Date(REFERENCE_NOW_MS + 10 * 3600 * 1000).toISOString(),
          rounds: [],
          dropSessions: [],
        }}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(markup).not.toContain("Vuốt ngang để xem các vòng");
    expect(markup).not.toContain("tự lập đội");
    expect(markup).not.toContain("Dưới 72 giờ");
    expect(markup).toContain("Đã đóng đăng ký");
    expect(markup).toContain("(GMT+7)");
  });

  it("hiện email liên hệ kèm liên kết gửi thư, bỏ trống thì ẩn cả mục (T-440)", () => {
    const render = (contactEmail: string | null) =>
      html(
        <CompetitionDetailView
          slug={SAMPLE_COMPETITION.slug}
          initialAuthenticated={false}
          initialCompetition={{ ...SAMPLE_COMPETITION, contactEmail }}
          referenceNowMs={REFERENCE_NOW_MS}
        />,
      );
    expect(render("btc@dut.udn.vn")).toContain('href="mailto:btc@dut.udn.vn"');
    expect(render(null)).not.toContain("mailto:");
  });

  it("không hiện liên kết tải khi rulesFileUrl lạ (miền ngoài) để tránh liên kết độc hại", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialAuthenticated={false}
        initialCompetition={{ ...SAMPLE_COMPETITION, rulesFileUrl: "https://evil.example/a.pdf" }}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );
    expect(markup).not.toContain("evil.example");
    expect(markup).toContain("Chưa có tệp thể lệ PDF.");
  });

  it("hiện bục Giải Nhất cao hơn Nhì/Ba, giải phụ Tiềm năng/Triển vọng, không ép liên trường và banner BKSHARK2026", () => {
    const markup = html(
      <CompetitionDetailView
        slug="bkshark-2026"
        initialAuthenticated={true}
        initialCompetition={{
          ...SAMPLE_COMPETITION,
          slug: "bkshark-2026",
          title: "BKSHARK2026",
          status: "RESULTS_PUBLISHED",
          interSchoolRequirement: { minTeamSize: 2, maxTeamSize: 5, minUniversities: 1 },
          prizeStructure: [
            "Giải Nhất: 30.000.000đ + Cúp vô địch",
            "Giải Nhì: 15.000.000đ + Cúp bạc",
            "Giải Ba: 8.000.000đ + Cúp đồng",
            "Giải Tiềm năng: 4.000.000đ + Kỷ niệm chương",
            "Giải Triển vọng: 3.000.000đ",
          ].join("\n"),
        }}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain("bkshark-2026.jpg");
    // Giải cao nhất đứng riêng, các giải sau xếp thang theo hạng.
    const ranks = [...markup.matchAll(/data-podium-rank="(\d)"/g)].map((match) => match[1]);
    expect(ranks).toEqual(["1", "2", "3"]);
    expect(markup).toContain("Giải Tiềm năng");
    expect(markup).toContain("Giải Triển vọng");
    expect(markup).toContain("Không bắt buộc liên trường");
    expect(markup).toContain("cùng một trường");
    expect(markup).toContain('href="/competitions/bkshark-2026/results"');
  });

  it("cột phải hiện khối Đội đang tìm thành viên cho Khách khi còn hạn mà không lộ tên đội (T-423)", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="guest"
        initialOpenRecruitingCount={3}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain('data-testid="recruiting-aside-open"');
    expect(markup).toContain("Đội đang tìm thành viên");
    expect(markup).toContain("3 đội đang tuyển thành viên.");
    expect(markup).toContain("Đăng nhập để xem đội");
    expect(markup).not.toContain('data-testid="recruiting-aside-closed"');
  });

  it("cột phải hiện khối Đội đang tìm thành viên cho Sinh viên khi còn hạn", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="eligible-student"
        initialOpenRecruitingCount={2}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain('data-testid="recruiting-aside-open"');
    expect(markup).toContain("Đội đang tìm thành viên");
    expect(markup).toContain('href="#recruiting-teams-heading"');
    expect(markup).toContain(`/teams/recruiting?competition=${SAMPLE_COMPETITION.id}`);
  });

  it("vai trò không phải sinh viên chỉ thấy số lượng, không có liên kết tới trang dành cho sinh viên", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="ineligible-role"
        initialOpenRecruitingCount={2}
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain("2 đội đang tuyển thành viên.");
    expect(markup).not.toContain("/teams/recruiting");
    expect(markup).not.toContain("Đăng nhập để xem đội");
  });

  it("chưa đếm được số đội thì không báo là chưa có đội nào", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="guest"
        initialCompetition={SAMPLE_COMPETITION}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain("Chưa tải được số đội đang tuyển.");
    expect(markup).not.toContain("Chưa có đội nào đăng tin tuyển.");
  });

  it("cột phải tự chốt xám vùng Đội đang tìm thành viên kèm biểu tượng khóa khi đã đóng đăng ký", () => {
    const markup = html(
      <CompetitionDetailView
        slug={SAMPLE_COMPETITION.slug}
        initialViewerState="eligible-student"
        initialOpenRecruitingCount={5}
        initialCompetition={{
          ...SAMPLE_COMPETITION,
          status: "JUDGING",
        }}
        referenceNowMs={REFERENCE_NOW_MS}
      />,
    );

    expect(markup).toContain('data-testid="recruiting-aside-closed"');
    expect(markup).toContain("Đã chốt");
    expect(markup).toContain("Không còn nhận đơn xin vào đội.");
    expect(markup).not.toContain("Đăng nhập để xem đội");
  });
});
