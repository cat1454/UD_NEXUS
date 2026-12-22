import { describe, expect, it } from "vitest";

import {
  buildCompetitionLoginUrl,
  buildDropRegisterHref,
  buildHasTeamHref,
  buildRulesDownloadFilename,
  formatCompetitionStatusLabel,
  formatCompetitionTemplate,
  formatDropSessionStatusLabel,
  formatInterSchoolDescription,
  formatInterSchoolRule,
  formatOrganizerUnitType,
  formatRoundStatusLabel,
  formatTeamSizeRange,
  formatVietnamDateTimeGmt7,
  formatVietnamShortDate,
  isSafeRulesFileUrl,
  parseCompetitionDetail,
  parseEligibilityItems,
  parsePrizeStructure,
  resolveCompetitionBannerUrl,
  resolveRegistrationAvailability,
  resolveDropSessionBadgeStatus,
  resolveRoundBadgeStatus,
  summarizeRegistrationDeadline,
} from "./detail-view-models";

describe("detail-view-models", () => {
  it("định dạng ngày giờ và ngày ngắn theo GMT+7 (Asia/Ho_Chi_Minh)", () => {
    // 2026-12-20T16:59:00.000Z => 23:59 ngày 20/12/2026 GMT+7
    const iso = "2026-12-20T16:59:00.000Z";
    expect(formatVietnamDateTimeGmt7(iso)).toContain("20/12/2026");
    expect(formatVietnamDateTimeGmt7(iso)).toContain("23:59");
    expect(formatVietnamDateTimeGmt7(iso)).toContain("(GMT+7)");
    expect(formatVietnamShortDate(iso)).toBe("20/12/2026");
    expect(formatVietnamDateTimeGmt7("not-a-date")).toBe("not-a-date");
  });

  it("định dạng quy mô đội và yêu cầu liên trường QT3", () => {
    expect(formatTeamSizeRange(3, 5)).toBe("3–5 thành viên");
    expect(formatTeamSizeRange(4, 4)).toBe("4 thành viên");
    expect(formatInterSchoolRule(1)).toBe("Không bắt buộc liên trường");
    expect(formatInterSchoolDescription(1)).toContain("cùng một trường");
    expect(formatInterSchoolRule(2)).toBe("Tối thiểu 2 trường Đại học Đà Nẵng");
    expect(formatInterSchoolDescription(2)).toContain("ít nhất 2 trường");
  });

  it("phân tích cơ cấu giải thưởng thành bục Nhất/Nhì/Ba, giải phụ và ghi chú", () => {
    const parsed = parsePrizeStructure(
      [
        "Giải Nhất: 30.000.000đ + Cúp vô địch BKSHARK2026 & Giấy chứng nhận",
        "- Giải Nhì: 15.000.000đ + Cúp bạc",
        "• Giải Ba: 8.000.000đ + Cúp đồng",
        "Giải Tiềm năng: 4.000.000đ + Kỷ niệm chương",
        "Giải Triển vọng: 3.000.000đ",
        "Tất cả đội vào chung kết đều nhận chứng nhận tham gia.",
      ].join("\n"),
    );

    expect(parsed.hasPodium).toBe(true);
    expect(parsed.first).toEqual({
      title: "Giải Nhất",
      amount: "30.000.000đ",
      perks: "Cúp vô địch BKSHARK2026 & Giấy chứng nhận",
    });
    expect(parsed.second).toEqual({
      title: "Giải Nhì",
      amount: "15.000.000đ",
      perks: "Cúp bạc",
    });
    expect(parsed.third).toEqual({
      title: "Giải Ba",
      amount: "8.000.000đ",
      perks: "Cúp đồng",
    });
    expect(parsed.specials).toHaveLength(2);
    expect(parsed.specials[0]?.title).toBe("Giải Tiềm năng");
    expect(parsed.notes).toEqual(["Tất cả đội vào chung kết đều nhận chứng nhận tham gia."]);

    const empty = parsePrizeStructure(null);
    expect(empty.hasPodium).toBe(false);
    expect(empty.specials).toEqual([]);
  });

  it("tách điều kiện dự thi thành danh sách gạch đầu dòng và kiểm tra an toàn bannerUrl", () => {
    expect(
      parseEligibilityItems("- Sinh viên ĐHĐN\n• Tối đa 1 đội\n\n  * Không yêu cầu liên trường"),
    ).toEqual(["Sinh viên ĐHĐN", "Tối đa 1 đội", "Không yêu cầu liên trường"]);
    expect(parseEligibilityItems(null)).toEqual([]);

    expect(resolveCompetitionBannerUrl({ slug: "bkshark-2026" })).toBe("/banners/bkshark-2026.jpg");
    expect(resolveCompetitionBannerUrl({ slug: "other", bannerUrl: "/banners/custom.png" })).toBe(
      "/banners/custom.png",
    );
    expect(
      resolveCompetitionBannerUrl({ slug: "other", bannerUrl: "https://evil.example/a.png" }),
    ).toBeNull();
    expect(
      resolveCompetitionBannerUrl({ slug: "other", bannerUrl: "/banners/../secret.png" }),
    ).toBeNull();
    expect(resolveCompetitionBannerUrl({ slug: "unknown-comp" })).toBeNull();
  });

  it("tóm tắt đếm ngược hạn đăng ký theo đúng ngưỡng normal, warning, critical và expired", () => {
    const deadline = "2026-12-25T10:00:00.000Z";

    const normal = summarizeRegistrationDeadline(deadline, 5 * 24 * 3600);
    expect(normal.tone).toBe("normal");
    expect(normal.icon).toBe("clock");
    expect(normal.text).toContain("5 ngày");

    const warning = summarizeRegistrationDeadline(deadline, 24 * 3600);
    expect(warning.tone).toBe("warning");
    expect(warning.icon).toBe("alert");

    const critical = summarizeRegistrationDeadline(deadline, 30);
    expect(critical.tone).toBe("critical");
    expect(critical.icon).toBe("alert");

    const expired = summarizeRegistrationDeadline(deadline, 0);
    expect(expired.tone).toBe("expired");
    expect(expired.icon).toBe("lock");
    expect(expired.badgeLabel).toBe("Đã hết hạn đăng ký");

    expect(summarizeRegistrationDeadline("không-hợp-lệ", null).badgeLabel).toBe("Chưa rõ hạn");
  });

  it("ranh giới 72 giờ: đúng 259_200s chưa cảnh báo, 259_199s mới cảnh báo; 60s khẩn cấp; 0s hết hạn", () => {
    const deadline = "2026-12-25T10:00:00.000Z";
    expect(summarizeRegistrationDeadline(deadline, 259_201).tone).toBe("normal");
    expect(summarizeRegistrationDeadline(deadline, 259_200).tone).toBe("normal");
    expect(summarizeRegistrationDeadline(deadline, 259_199).tone).toBe("warning");
    expect(summarizeRegistrationDeadline(deadline, 61).tone).toBe("warning");
    expect(summarizeRegistrationDeadline(deadline, 60).tone).toBe("critical");
    expect(summarizeRegistrationDeadline(deadline, 1).tone).toBe("critical");
    expect(summarizeRegistrationDeadline(deadline, 0).tone).toBe("expired");
  });

  it("vùng aria-live chỉ đổi theo mốc, không đổi theo từng giây", () => {
    const deadline = "2026-12-25T10:00:00.000Z";
    const keys = new Set<string>();
    for (let s = 50; s >= 31; s -= 1) {
      keys.add(summarizeRegistrationDeadline(deadline, s).milestoneKey);
    }
    expect(keys.size).toBe(1);
    expect(summarizeRegistrationDeadline(deadline, 0).milestoneAnnouncement).toContain(
      "Đã hết hạn",
    );
  });

  it("chỉ cho đăng ký khi PUBLISHED và còn hạn; mọi trạng thái khác bị khóa kèm lý do", () => {
    expect(resolveRegistrationAvailability("PUBLISHED", 10)).toEqual({ open: true });
    expect(resolveRegistrationAvailability("PUBLISHED", null)).toEqual({ open: true });
    for (const status of [
      "DRAFT",
      "JUDGING",
      "RESULTS_STAGED",
      "RESULTS_PUBLISHED",
      "ARCHIVED",
    ] as const) {
      expect(resolveRegistrationAvailability(status, 999_999).open).toBe(false);
    }
    expect(resolveRegistrationAvailability("PUBLISHED", 0)).toMatchObject({
      open: false,
      shortReason: "Đã hết hạn đăng ký",
    });
  });

  it("chỉ chấp nhận liên kết thể lệ API-18 cùng gốc và kiểm tra hình dạng phản hồi API-17", () => {
    expect(isSafeRulesFileUrl("/api/v1/competitions/a-b/rules-file", "a-b")).toBe(true);
    expect(isSafeRulesFileUrl("https://evil.example/x.pdf", "a-b")).toBe(false);
    expect(isSafeRulesFileUrl("javascript:alert(1)", "a-b")).toBe(false);
    expect(isSafeRulesFileUrl(null, "a-b")).toBe(false);
    expect(parseCompetitionDetail(null)).toBeNull();
    expect(parseCompetitionDetail({ id: "x" })).toBeNull();
    expect(buildRulesDownloadFilename("../a;b.pdf")).toMatch(/^[A-Za-z0-9_-]+-the-le\.pdf$/);
  });

  it("tạo đúng đường dẫn đăng nhập UF-01 và điều hướng 2 luồng đăng ký", () => {
    expect(buildCompetitionLoginUrl("ud-hackathon-2026")).toBe(
      "/login?returnTo=%2Fcompetitions%2Fud-hackathon-2026",
    );
    expect(buildHasTeamHref("comp-123")).toEqual({
      pathname: "/teams/new",
      query: { competitionId: "comp-123" },
    });
    expect(buildDropRegisterHref("comp-123")).toEqual({
      pathname: "/drop",
      query: { competitionId: "comp-123" },
    });
    expect(buildRulesDownloadFilename("ud-hackathon-2026")).toBe("ud-hackathon-2026-the-le.pdf");
  });

  it("ánh xạ nhãn tiếng Việt và badge status đầy đủ", () => {
    expect(formatCompetitionStatusLabel("PUBLISHED")).toBe("Đã công bố");
    expect(formatCompetitionTemplate("HACKATHON_48H")).toBe("Hackathon 48 giờ");
    expect(formatOrganizerUnitType("CLUB")).toBe("Câu lạc bộ");
    expect(formatRoundStatusLabel("OPEN")).toBe("Đang mở nộp bài");
    expect(resolveRoundBadgeStatus("DONE")).toBe("PUBLISHED");
    expect(resolveRoundBadgeStatus("OPEN")).toBe("OPEN");
    expect(formatDropSessionStatusLabel("SCHEDULED")).toBe("Đã lên lịch");
    expect(resolveDropSessionBadgeStatus("SCHEDULED")).toBe("UPCOMING");
    expect(resolveDropSessionBadgeStatus("COLLECTING")).toBe("OPEN");
    expect(resolveDropSessionBadgeStatus("POSTPONED")).toBe("LINK_FIX_REQUIRED");
  });
});
