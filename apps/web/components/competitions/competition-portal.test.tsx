import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { describeCountdown } from "@/components/ui/countdown";
import { ErrorAlert } from "@/components/ui/error-alert";
import { EmptyState, LoadingSkeleton } from "@/components/ui/states";
import { StatusBadge } from "@/components/ui/status-badge";

import { CompetitionCard } from "./competition-card";
import { CompetitionDeadlineCell } from "./competition-list";
import {
  COMPETITION_STATUS_OPTIONS,
  DEADLINE_PROGRESS_WINDOW_SEC,
  DEFAULT_PORTAL_FILTERS,
  buildCompetitionsApiUrl,
  buildPortalSearchParams,
  changePhase,
  countActiveFilters,
  computeDeadlineProgress,
  describeCompetitionStatus,
  formatDateTimeGmt7,
  formatInterSchoolText,
  parseApiErrorResponse,
  parsePortalFilters,
  statusOptionsForPhase,
  type CompetitionCardItem,
} from "./portal-model";
import { computeNextCountdownDelayMs, startLiveCountdown } from "./use-live-countdown";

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
      phase: "ONGOING",
      groupBy: "",
      keyword: "Hackathon",
      status: "PUBLISHED",
      organizerUnitId: "01940000-0000-7000-8000-000000000010",
      field: "AI & Data",
      closingSoon: false,
      singleSchool: false,
      hasDropSession: false,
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

  it("chọn nhanh đi qua URL và API, đổi giai đoạn thì gỡ", () => {
    const filters = parsePortalFilters(
      new URLSearchParams("closingSoon=true&hasDropSession=true&singleSchool=1&status=JUDGING"),
    );
    expect(filters).toMatchObject({ closingSoon: true, hasDropSession: true, singleSchool: false });
    expect(countActiveFilters(filters)).toBe(3);
    expect(buildPortalSearchParams(filters).toString()).toBe(
      "status=JUDGING&closingSoon=true&hasDropSession=true",
    );
    expect(buildCompetitionsApiUrl(filters)).toContain("closingSoon=true&hasDropSession=true");
    const past = changePhase(filters, "PAST");
    expect(countActiveFilters(past)).toBe(0);
    expect(past.sort).toBe("registrationDeadline,desc;title,asc");
    expect(parsePortalFilters(new URLSearchParams("phase=PAST&closingSoon=true")).closingSoon).toBe(
      false,
    );
  });

  it("giữ giai đoạn và cách nhóm trên URL, đổi sắp xếp mặc định theo giai đoạn (T-422)", () => {
    const past = parsePortalFilters(new URLSearchParams("phase=PAST&groupBy=YEAR"));
    expect(past).toMatchObject({
      phase: "PAST",
      groupBy: "YEAR",
      sort: "registrationDeadline,desc;title,asc",
    });
    expect(buildPortalSearchParams(past).toString()).toBe("phase=PAST&groupBy=YEAR");
    expect(buildCompetitionsApiUrl(past, "2026")).toContain("phase=PAST&groupBy=YEAR&group=2026");
    expect(parsePortalFilters(new URLSearchParams("phase=X&groupBy=Y"))).toEqual(
      DEFAULT_PORTAL_FILTERS,
    );
  });

  it("liên kết cũ chỉ có trạng thái mở đúng giai đoạn; mỗi giai đoạn có trạng thái riêng", () => {
    expect(parsePortalFilters(new URLSearchParams("status=ARCHIVED")).phase).toBe("PAST");
    expect(parsePortalFilters(new URLSearchParams("phase=PAST&status=JUDGING")).phase).toBe(
      "ONGOING",
    );
    expect(statusOptionsForPhase("PAST").map(({ value }) => value)).toEqual([
      "RESULTS_PUBLISHED",
      "ARCHIVED",
    ]);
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

  it("đọc lỗi phẳng của API và chỉ giữ mã tham chiếu ở lỗi hệ thống", () => {
    const body = { message: "m", hint: "h", correlationId: "corr-xyz" };
    expect(parseApiErrorResponse(503, body)).toEqual(body);
    expect(parseApiErrorResponse(429, body)).toEqual({ message: "m", hint: "h" });
  });
});

describe("CompetitionCard (SC-01)", () => {
  it("cuộc thi đã tổ chức hiện số liệu, giải và lối vào kết quả thay cho đếm ngược (T-422)", () => {
    const html = renderToStaticMarkup(
      <CompetitionCard
        competition={{
          ...SAMPLE_COMPETITION,
          status: "RESULTS_PUBLISHED",
          archive: {
            teams: 12,
            students: 48,
            universities: 5,
            awards: ["Nhất", "Nhì", "Ba", "Khuyến khích"].map((name) => ({
              awardTitle: `Giải ${name}`,
              medal: null,
              teamName: `Đội ${name}`,
            })),
          },
        }}
        serverTime="2026-12-17T00:00:00.000Z"
      />,
    );
    expect(html).toContain("12 đội · 48 sinh viên · 5 trường");
    expect(html).toContain("Đội Ba");
    expect(html).not.toContain("Đội Khuyến khích");
    expect(html).toContain("và 1 giải khác");
    expect(html).toContain('href="/competitions/ud-hackathon-2026/results"');
    expect(html).not.toContain('role="timer"');
  });

  it("hiển thị đủ 4 chỉ số, đơn vị tổ chức, nhãn trạng thái và cảnh báo < 72 giờ (36h = 50%) có biểu tượng đồng hồ + chữ Còn", () => {
    // Còn 36 giờ (129_600s < 259_200s) => thanh tiến trình 50% + warning + SVG clock + chữ "Còn"
    const serverTime = "2026-12-17T00:00:00.000Z";
    const markup = html(
      <CompetitionCard competition={SAMPLE_COMPETITION} serverTime={serverTime} />,
    );

    // 1. Tên cuộc thi là link tới /competitions/[slug]
    expect(markup).toContain('href="/competitions/ud-hackathon-2026"');
    expect(markup).toContain(SAMPLE_COMPETITION.title);

    // 2. Đồng hồ đếm ngược < 72 giờ: warning + progressbar 50% + SVG clock + chữ "Còn" + aria-live="polite"
    expect(markup).toContain('data-tone="warning"');
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="50"');
    expect(markup).toContain("width:50%");
    expect(markup).toContain('data-warning="true"');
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
    expect(markup).toContain("Đã công bố");
    expect(markup).not.toContain("Đang mở đăng ký");
  });

  it("khi còn trên 72 giờ thì đồng hồ ở trạng thái normal, không có thanh tiến trình", () => {
    const serverTime = "2026-12-10T00:00:00.000Z";
    const markup = html(
      <CompetitionCard competition={SAMPLE_COMPETITION} serverTime={serverTime} />,
    );

    expect(markup).toContain('data-tone="normal"');
    expect(markup).not.toContain('role="progressbar"');
    expect(markup).toContain("Còn");
    expect(markup).toContain("Hạn:");
    expect(markup).toContain("GMT+7");
  });

  it("tại đúng mốc 72 giờ (259_200s) hiển thị thanh tiến trình 0% và chưa bật màu cảnh báo", () => {
    const deadlineMs = Date.parse(SAMPLE_COMPETITION.registrationDeadline);
    const exact72hServerTime = new Date(
      deadlineMs - DEADLINE_PROGRESS_WINDOW_SEC * 1000,
    ).toISOString();
    const markup = html(
      <CompetitionCard competition={SAMPLE_COMPETITION} serverTime={exact72hServerTime} />,
    );

    expect(markup).toContain('data-tone="normal"');
    expect(markup).toContain('role="progressbar"');
    expect(markup).toContain('aria-valuenow="0"');
    expect(markup).toContain("width:0%");
    expect(markup).toContain('data-warning="false"');
    expect(markup).not.toContain("Dưới 72 giờ");
    expect(markup).not.toContain("bg-warning");

    // Kiểm tra tương tự trên CompetitionDeadlineCell (chế độ Bảng) có aria-live="polite" và chưa cảnh báo
    const cellMarkup = html(
      <CompetitionDeadlineCell
        deadline={SAMPLE_COMPETITION.registrationDeadline}
        serverTime={exact72hServerTime}
      />,
    );
    expect(cellMarkup).toContain('data-tone="normal"');
    expect(cellMarkup).toContain('aria-live="polite"');
    expect(cellMarkup).not.toContain("text-warning");

    expect(computeDeadlineProgress(DEADLINE_PROGRESS_WINDOW_SEC + 1)).toBeNull();
    expect(computeDeadlineProgress(DEADLINE_PROGRESS_WINDOW_SEC)).toEqual({
      percent: 0,
      roundedPercent: 0,
      isWarning: false,
    });
    expect(computeDeadlineProgress(129_600)).toEqual({
      percent: 50,
      roundedPercent: 50,
      isWarning: true,
    });
    expect(computeDeadlineProgress(0)).toBeNull();
  });

  it("cuộc thi PUBLISHED đã quá hạn hiển thị nhất quán Đã công bố và Đã hết hạn ở cả Thẻ và Bảng", () => {
    const expiredCompetition: CompetitionCardItem = {
      ...SAMPLE_COMPETITION,
      status: "PUBLISHED",
      registrationDeadline: "2026-12-16T10:00:00.000Z",
    };
    const serverTime = "2026-12-17T10:00:00.000Z";
    const statusInfo = describeCompetitionStatus(expiredCompetition.status);

    expect(statusInfo.label).toBe("Đã công bố");
    expect(COMPETITION_STATUS_OPTIONS.find((opt) => opt.value === "PUBLISHED")?.label).toBe(
      "Đã công bố",
    );

    const cardMarkup = html(
      <CompetitionCard competition={expiredCompetition} serverTime={serverTime} />,
    );
    expect(cardMarkup).toContain("Đã công bố");
    expect(cardMarkup).toContain("Đã hết hạn");
    expect(cardMarkup).not.toContain('role="progressbar"');
    expect(cardMarkup).not.toContain("Đang mở đăng ký");

    const tableCellMarkup = html(
      <div>
        <StatusBadge status={statusInfo.badgeStatus} label={statusInfo.label} />
        <CompetitionDeadlineCell
          deadline={expiredCompetition.registrationDeadline}
          serverTime={serverTime}
        />
      </div>,
    );
    expect(tableCellMarkup).toContain("Đã công bố");
    expect(tableCellMarkup).toContain("Đã hết hạn");
    expect(tableCellMarkup).toContain('data-tone="expired"');
    expect(tableCellMarkup).not.toContain("Đang mở đăng ký");
  });

  it("CompetitionDeadlineCell (chế độ Bảng) hiển thị đúng phút cuối 00:02 với sắc thái critical", () => {
    const serverTime = "2026-12-18T11:59:58.000Z";
    const markup = html(
      <CompetitionDeadlineCell
        deadline={SAMPLE_COMPETITION.registrationDeadline}
        serverTime={serverTime}
      />,
    );

    expect(markup).toContain('data-tone="critical"');
    expect(markup).toContain("Còn 00:02");
  });
});

describe("use-live-countdown (đồng bộ giờ máy chủ cho cả Thẻ và Bảng)", () => {
  it("đếm từng giây ở phút cuối và chuyển sang Đã hết hạn đúng mốc 0s với fake timers", () => {
    vi.useFakeTimers();
    try {
      const serverTimeMs = Date.parse("2026-12-17T10:00:00.000Z");
      const deadlineMs = serverTimeMs + 2_000;
      vi.setSystemTime(serverTimeMs);

      const ticks: number[] = [];
      const stop = startLiveCountdown({
        deadlineMs,
        serverTimeMs,
        onTick: (sec) => ticks.push(sec),
      });

      expect(ticks).toEqual([]);
      vi.advanceTimersByTime(1_000);
      expect(ticks).toEqual([1]);
      expect(describeCountdown(ticks[0]!, { mode: "deadline" }).visualText).toBe("Còn 00:01");

      vi.advanceTimersByTime(1_000);
      expect(ticks).toEqual([1, 0]);
      const expired = describeCountdown(ticks[1]!, { mode: "deadline" });
      expect(expired.tone).toBe("expired");
      expect(expired.visualText).toBe("Đã hết hạn");

      // Sau khi hết hạn không còn timer chạy thêm
      vi.advanceTimersByTime(5_000);
      expect(ticks).toEqual([1, 0]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("vùng aria-live chỉ cập nhật theo mốc, không spam mỗi giây ở phút cuối", () => {
    vi.useFakeTimers();
    try {
      const serverTimeMs = Date.parse("2026-12-17T10:00:00.000Z");
      const deadlineMs = serverTimeMs + 32_000;
      vi.setSystemTime(serverTimeMs);

      const milestones: string[] = [];
      let lastKey = "";
      const stop = startLiveCountdown({
        deadlineMs,
        serverTimeMs,
        onTick: (sec) => {
          const snap = describeCountdown(sec, {
            mode: "deadline",
            warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
            label: "Hạn đăng ký",
          });
          if (snap.milestoneKey !== lastKey) {
            lastKey = snap.milestoneKey;
            milestones.push(snap.milestoneAnnouncement);
          }
        },
      });

      // 31s -> 29s -> ... -> 10s -> ... -> 0s: chỉ phát thông báo tại mốc 30s, 10s, và expired
      vi.advanceTimersByTime(32_000);
      expect(milestones).toEqual([
        "Hạn đăng ký: Cảnh báo, còn 1 phút",
        "Hạn đăng ký: Cảnh báo, còn 30 giây cuối",
        "Hạn đăng ký: Cảnh báo, còn 10 giây cuối",
        "Hạn đăng ký: Đã hết hạn",
      ]);

      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("chuyển đúng 3 mốc > 72h -> đúng 72h (0%, chưa cảnh báo) -> < 72h (cảnh báo) với fake timers", () => {
    vi.useFakeTimers();
    try {
      const serverTimeMs = Date.parse("2026-12-17T10:00:00.000Z");
      const deadlineMs = serverTimeMs + (DEADLINE_PROGRESS_WINDOW_SEC + 2) * 1000;
      vi.setSystemTime(serverTimeMs);

      const ticks: number[] = [];
      const stop = startLiveCountdown({
        deadlineMs,
        serverTimeMs,
        onTick: (sec) => ticks.push(sec),
      });

      // Trước khi chạy timer (+0s, còn 72h + 2s): chưa có thanh tiến trình
      expect(computeDeadlineProgress(DEADLINE_PROGRESS_WINDOW_SEC + 2)).toBeNull();

      // Tại +2s (đúng 72:00:00 = 259_200s): hiện thanh 0% nhưng tone vẫn normal (chưa cảnh báo)
      vi.advanceTimersByTime(2_000);
      expect(ticks).toEqual([DEADLINE_PROGRESS_WINDOW_SEC]);
      expect(computeDeadlineProgress(ticks[0]!)).toEqual({
        percent: 0,
        roundedPercent: 0,
        isWarning: false,
      });
      expect(
        describeCountdown(ticks[0]!, {
          mode: "deadline",
          warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
        }).tone,
      ).toBe("normal");

      // Tại +3s (71:59:59 = 259_199s): lập tức chuyển sang warning và thanh bắt đầu tăng
      vi.advanceTimersByTime(1_000);
      expect(ticks).toEqual([DEADLINE_PROGRESS_WINDOW_SEC, DEADLINE_PROGRESS_WINDOW_SEC - 1]);
      const warningProgress = computeDeadlineProgress(ticks[1]!);
      expect(warningProgress?.isWarning).toBe(true);
      expect(warningProgress?.percent).toBeGreaterThan(0);

      const warningSnapshot = describeCountdown(ticks[1]!, {
        mode: "deadline",
        warningThresholdSeconds: DEADLINE_PROGRESS_WINDOW_SEC,
      });
      expect(warningSnapshot.tone).toBe("warning");
      expect(warningSnapshot.statusLabel).toBe("Dưới 72 giờ");

      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("truyền serverOffsetMs cố định giúp đồng hồ không bị tua ngược khi mount lại sau thời gian trôi qua", () => {
    vi.useFakeTimers();
    try {
      const serverTimeMs = Date.parse("2026-12-17T10:00:00.000Z");
      const deadlineMs = serverTimeMs + 10_000;
      vi.setSystemTime(serverTimeMs);

      // Giả lập đã trôi qua 4 giây kể từ lúc nhận serverTime (serverOffsetMs = 0)
      vi.advanceTimersByTime(4_000);
      const ticks: number[] = [];
      const stop = startLiveCountdown({
        deadlineMs,
        serverTimeMs,
        serverOffsetMs: 0,
        onTick: (sec) => ticks.push(sec),
      });

      // Giây tiếp theo phải là 5 (còn 6s -> còn 5s), không bị tua ngược về 9
      vi.advanceTimersByTime(1_000);
      expect(ticks).toEqual([5]);
      stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("dọn dẹp timer sạch sẽ khi unmount hoặc hủy đăng ký", () => {
    vi.useFakeTimers();
    try {
      const serverTimeMs = Date.parse("2026-12-17T10:00:00.000Z");
      const deadlineMs = serverTimeMs + 10_000;
      vi.setSystemTime(serverTimeMs);

      const ticks: number[] = [];
      const stop = startLiveCountdown({
        deadlineMs,
        serverTimeMs,
        onTick: (sec) => ticks.push(sec),
      });

      stop();
      vi.advanceTimersByTime(15_000);
      expect(ticks).toEqual([]);
      expect(computeNextCountdownDelayMs(0)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Các trạng thái đang tải / trống / lỗi của SC-01", () => {
  it("LoadingSkeleton hiển thị đúng 3 thẻ skeleton khi đang tải", () => {
    const markup = html(
      <LoadingSkeleton variant="card" count={3} label="Đang tải danh sách cuộc thi" />,
    );
    expect(markup).toContain('role="status"');
    expect(markup).toContain('aria-busy="true"');
    const cardCount = (markup.match(/rounded-md border border-border bg-surface p-5/g) ?? [])
      .length;
    expect(cardCount).toBe(3);
  });

  it("EmptyState hiển thị thông báo trống và nút Xóa bộ lọc", () => {
    const markup = html(
      <EmptyState
        title="Không có cuộc thi khớp bộ lọc"
        description="Thử thay đổi từ khóa tìm kiếm hoặc xóa bộ lọc để xem toàn bộ cuộc thi đang mở."
        action={<button type="button">Xóa bộ lọc</button>}
      />,
    );
    expect(markup).toContain("Không có cuộc thi khớp bộ lọc");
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

describe("CompetitionCard: dòng lĩnh vực và biểu mẫu", () => {
  const metadata = (field: string | null) =>
    html(
      <CompetitionCard
        competition={{ ...SAMPLE_COMPETITION, field }}
        serverTime="2026-12-10T00:00:00.000Z"
      />,
    );

  it("lĩnh vực trùng tên biểu mẫu chỉ hiện một lần", () => {
    expect(metadata("Hackathon 48h").match(/Hackathon 48h/g)).toHaveLength(1);
  });

  it("nối lĩnh vực với biểu mẫu và không để dấu chấm thừa ở cuối", () => {
    expect(metadata("AI & Data")).toContain(">AI &amp; Data · Hackathon 48h</span>");
    expect(metadata(null)).toContain(">Hackathon 48h</span>");
  });
});
