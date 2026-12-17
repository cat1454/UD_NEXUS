import { describe, expect, it } from "vitest";

import {
  buildCompetitionLoginUrl,
  buildDropRegisterHref,
  buildHasTeamHref,
  buildRulesDownloadFilename,
  formatCompetitionStatusLabel,
  formatCompetitionTemplate,
  formatDropSessionStatusLabel,
  formatInterSchoolRule,
  formatOrganizerUnitType,
  formatRoundStatusLabel,
  formatTeamSizeRange,
  formatVietnamDateTimeGmt7,
  formatVietnamShortDate,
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
    expect(formatInterSchoolRule(2)).toBe("Tối thiểu 2 trường ĐHĐN");
  });

  it("tóm tắt đếm ngược hạn đăng ký theo đúng ngưỡng normal, warning, critical và expired", () => {
    const deadline = "2026-12-25T10:00:00.000Z";
    const deadlineMs = Date.parse(deadline);

    const normal = summarizeRegistrationDeadline(deadline, deadlineMs - 5 * 24 * 3600 * 1000);
    expect(normal.tone).toBe("normal");
    expect(normal.icon).toBe("clock");
    expect(normal.text).toContain("5 ngày");

    const warning = summarizeRegistrationDeadline(deadline, deadlineMs - 24 * 3600 * 1000);
    expect(warning.tone).toBe("warning");
    expect(warning.icon).toBe("alert");

    const critical = summarizeRegistrationDeadline(deadline, deadlineMs - 30 * 1000);
    expect(critical.tone).toBe("critical");
    expect(critical.icon).toBe("alert");

    const expired = summarizeRegistrationDeadline(deadline, deadlineMs + 1000);
    expect(expired.tone).toBe("expired");
    expect(expired.icon).toBe("lock");
    expect(expired.badgeLabel).toBe("Đã hết hạn đăng ký");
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
    expect(formatCompetitionStatusLabel("PUBLISHED")).toBe("Đang mở đăng ký");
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
