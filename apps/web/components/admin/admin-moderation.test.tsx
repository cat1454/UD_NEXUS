// Kiểm thử logic thuần và hiển thị ban đầu của trang Kiểm duyệt (SC-38). Luồng tương tác: E2E.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  decideModerationAppealEndpoint,
  resolveModerationReportEndpoint,
} from "@/lib/moderation/endpoints";

import {
  APPEAL_DECISION_OPTIONS,
  appealDoneText,
  buildAppealBody,
  appealsEmptyCopy,
  buildAppealsUrl,
  buildReportsUrl,
  buildResolveBody,
  decisionBlocker,
  isActionableReport,
  moderationTabHref,
  nextSanctionLevel,
  parseModerationTab,
  readEvidence,
  reportReasonText,
  reportStatusBadge,
  reportsEmptyCopy,
  resolveDoneText,
  sanctionHistoryText,
  targetSource,
  targetTypeText,
  verdictOptions,
  type ModerationReport,
} from "./admin-moderation-model";
import { AdminModerationView } from "./admin-moderation-view";
import { ModerationReportDetail } from "./moderation-report-detail";

const REPORT: ModerationReport = {
  reportId: "0193b000-0000-7000-8000-000000000001",
  targetType: "DROP_MESSAGE",
  targetId: "0193b000-0000-7000-8000-000000000002",
  status: "AUTO_HIDDEN",
  createdAt: "2026-12-20T01:00:00.000Z",
  reportCount: 3,
  reasons: [
    { code: "PERSONAL_INFO", detail: "Gửi số điện thoại" },
    { code: "MA_LA", detail: null },
  ],
  evidenceSnapshot: { body: "gọi mình số 09xx", alias: "Hổ Kinh doanh", extra: { secret: 1 } },
  priorSanctionsSummary: { WARNING: 1, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 },
};

describe("đường dẫn và bộ lọc", () => {
  it("đọc và ghi tab trên đường dẫn, giá trị lạ về tab báo cáo", () => {
    expect(parseModerationTab("appeals")).toBe("appeals");
    expect(parseModerationTab(["appeals", "x"])).toBe("appeals");
    expect(parseModerationTab("khac")).toBe("reports");
    expect(parseModerationTab(undefined)).toBe("reports");
    const at = { pathname: "/admin/moderation", search: "?a=1&tab=appeals" };
    expect(moderationTabHref("reports", at)).toBe("/admin/moderation?a=1");
    expect(moderationTabHref("appeals", { ...at, search: "" })).toBe(
      "/admin/moderation?tab=appeals",
    );
  });

  it("chỉ gửi tham số lọc đã chọn", () => {
    expect(buildReportsUrl({ page: 1, status: "", targetType: "" })).toBe(
      "/api/v1/moderation/reports?page=1&size=20",
    );
    expect(buildReportsUrl({ page: 2, status: "OPEN", targetType: "FEED_POST", size: 1 })).toBe(
      "/api/v1/moderation/reports?page=2&size=1&status=OPEN&targetType=FEED_POST",
    );
    expect(buildAppealsUrl({ page: 1, status: "PENDING" })).toBe(
      "/api/v1/moderation/appeals?page=1&size=20&status=PENDING",
    );
  });

  it("câu trống theo đúng bộ lọc và đặc tả SC-38", () => {
    expect(reportsEmptyCopy("", false).title).toBe("Không còn báo cáo cần xử lý");
    expect(reportsEmptyCopy("", true).title).toBe("Không có báo cáo phù hợp bộ lọc");
    expect(appealsEmptyCopy("PENDING").title).toBe("Không còn khiếu nại chờ xử lý");
    expect(appealsEmptyCopy("ACCEPTED").title).toBe("Chưa có khiếu nại phù hợp");
  });
});

describe("chế tài theo QT11", () => {
  it.each([
    [{ WARNING: 0, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 }, "WARNING"],
    [{ WARNING: 1, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 }, "ANON_RESTRICT_7D"],
    [{ WARNING: 1, ANON_RESTRICT_7D: 1, ACCOUNT_LOCK: 0 }, "ACCOUNT_LOCK"],
    [{ WARNING: 1, ANON_RESTRICT_7D: 1, ACCOUNT_LOCK: 2 }, "ACCOUNT_LOCK"],
  ] as const)("bậc kế tiếp của %j là %s", (summary, expected) => {
    expect(nextSanctionLevel(summary)).toBe(expected);
  });

  it("tóm tắt lịch sử chế tài", () => {
    expect(sanctionHistoryText({ WARNING: 0, ANON_RESTRICT_7D: 0, ACCOUNT_LOCK: 0 })).toBe(
      "Chưa từng bị xử lý vi phạm",
    );
    expect(sanctionHistoryText({ WARNING: 1, ANON_RESTRICT_7D: 1, ACCOUNT_LOCK: 0 })).toBe(
      "1 cảnh cáo, 1 lần hạn chế ẩn danh",
    );
  });

  it("body gửi đi khớp hợp đồng API-125 ở cả hai kết luận", () => {
    const schema = resolveModerationReportEndpoint.body;
    const violation = buildResolveBody("VIOLATION", "  Lộ số điện thoại ", "WARNING");
    expect(violation).toEqual({
      verdict: "VIOLATION",
      sanctionLevel: "WARNING",
      note: "Lộ số điện thoại",
    });
    expect(schema?.safeParse(violation).success).toBe(true);
    expect(buildResolveBody("DISMISS", "  ", "WARNING")).toEqual({ verdict: "DISMISS" });
    expect(
      schema?.safeParse(buildResolveBody("DISMISS", "Không có căn cứ", "WARNING")).success,
    ).toBe(true);
    expect(schema?.safeParse(buildResolveBody("VIOLATION", " ", "WARNING")).success).toBe(false);
  });

  it("khóa nút gửi khi chưa chọn hoặc thiếu lý do bắt buộc", () => {
    const [violation, dismiss] = verdictOptions("WARNING");
    expect(decisionBlocker(undefined, "có lý do")).toBe("Chọn một quyết định");
    expect(decisionBlocker(violation, "  ")).toBe("Nhập lý do để gửi");
    expect(decisionBlocker(violation, "Có căn cứ")).toBeUndefined();
    expect(decisionBlocker(dismiss, "")).toBeUndefined();
    for (const option of APPEAL_DECISION_OPTIONS) {
      expect(decisionBlocker(option, "")).toBe("Nhập lý do để gửi");
      const body = buildAppealBody(option.value, " Có căn cứ ");
      expect(decideModerationAppealEndpoint.body?.safeParse(body).success).toBe(true);
    }
  });
});

describe("lựa chọn khi xử lý khiếu nại", () => {
  it("chấp nhận thì nói rõ nội dung có hiện lại không; từ chối thì không gửi mục này", () => {
    expect(buildAppealBody("ACCEPT_RESTORE", "x")).toMatchObject({ restoreContent: true });
    expect(buildAppealBody("ACCEPT_KEEP_REMOVED", "x")).toMatchObject({ restoreContent: false });
    expect(buildAppealBody("REJECT", " x ")).toEqual({ decision: "REJECT", note: "x" });
  });

  it("báo trước người vi phạm sẽ đọc lý do kết luận", () => {
    expect(verdictOptions("WARNING")[0]?.noteHint).toContain("Người vi phạm sẽ đọc được");
  });
});

describe("nhãn hiển thị", () => {
  it("mã lạ hiện câu trung tính, không lộ mã thô", () => {
    expect(reportReasonText("SPAM")).toBe("Tin rác hoặc lặp nội dung");
    expect(reportReasonText("MA_LA")).toBe("Lý do khác");
    expect(targetTypeText("MA_LA")).toBe("Nội dung khác");
    expect(reportStatusBadge("RESOLVED_DISMISSED").label).toBe("Đã bác bỏ");
  });

  it("tách nguồn thành nơi đăng và loại nội dung", () => {
    expect(targetSource("FEED_COMMENT")).toEqual({ place: "Bảng tin", kind: "Bình luận" });
    expect(targetSource("DROP_MESSAGE").place).toBe("Phòng ghép đội");
  });

  it("chỉ báo cáo còn mở mới kết luận được", () => {
    expect(isActionableReport({ status: "OPEN" })).toBe(true);
    expect(isActionableReport({ status: "AUTO_HIDDEN" })).toBe(true);
    expect(isActionableReport({ status: "RESOLVED_VIOLATION" })).toBe(false);
  });

  it("đọc bản chụp thiếu hoặc sai kiểu mà không hỏng", () => {
    expect(readEvidence({ body: 12, alias: "  " })).toEqual({
      body: null,
      alias: null,
      createdAt: null,
    });
  });

  it("câu kết quả nêu chế tài và trạng thái tài khoản", () => {
    expect(
      resolveDoneText({
        reportId: REPORT.reportId,
        resolvedReportCount: 3,
        verdict: "VIOLATION",
        sanctionLevel: "ACCOUNT_LOCK",
      }),
    ).toBe("Đã xử lý 3 báo cáo: vi phạm, áp dụng khóa tài khoản.");
    expect(
      appealDoneText({
        appealId: REPORT.reportId,
        status: "ACCEPTED",
        accountStatus: "SUSPENDED",
        contentRestored: true,
      }),
    ).toBe(
      "Đã chấp nhận khiếu nại và thu hồi quyết định xử lý. Nội dung đã hiện lại. Tài khoản đang bị khóa.",
    );
  });
});

describe("AdminModerationView", () => {
  it("có hai tab thật và hiện khung xương, không nháy câu trống", () => {
    const html = renderToStaticMarkup(<AdminModerationView />);
    expect(html).toContain(">Kiểm duyệt</h1>");
    expect(html.match(/role="tab"/g)).toHaveLength(2);
    expect(html.match(/role="tabpanel"/g)).toHaveLength(2);
    expect(html).toContain("Đang tải hàng đợi kiểm duyệt");
    expect(html).not.toContain("Không còn báo cáo cần xử lý");
  });

  it("mở thẳng tab khiếu nại", () => {
    const html = renderToStaticMarkup(<AdminModerationView initialTab="appeals" />);
    expect(html).toContain("Đang tải danh sách khiếu nại");
    expect(html).not.toContain("Đang tải hàng đợi kiểm duyệt");
  });
});

describe("ModerationReportDetail", () => {
  const noop = () => undefined;

  it("hiện bản chụp, bí danh và lịch sử, chưa có danh tính thật", () => {
    const html = renderToStaticMarkup(
      <ModerationReportDetail report={REPORT} onResolved={noop} onStale={noop} />,
    );
    expect(html).toContain("gọi mình số 09xx");
    expect(html).toContain("Hổ Kinh doanh");
    expect(html).toContain("1 cảnh cáo");
    expect(html).toContain("Cố tình tiết lộ thông tin cá nhân: Gửi số điện thoại");
    expect(html).toContain("Xem danh tính thật");
    expect(html).not.toContain("lượt xem đã ghi nhật ký");
    expect(html).not.toMatch(/AUTO_HIDDEN|DROP_MESSAGE|PERSONAL_INFO|MA_LA|secret/);
  });

  it("báo cáo đã xử lý không còn nút kết luận", () => {
    const html = renderToStaticMarkup(
      <ModerationReportDetail
        report={{ ...REPORT, status: "RESOLVED_VIOLATION" }}
        onResolved={noop}
        onStale={noop}
      />,
    );
    expect(html).not.toContain("Kết luận báo cáo");
  });
});
