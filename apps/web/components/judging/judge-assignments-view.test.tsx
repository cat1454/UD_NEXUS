import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { JudgeAssignmentListItem } from "@/lib/judging/assignments-model";

import {
  describeDeadline,
  describeJudgeStatus,
  formatShortDateTime,
  primaryActionLabel,
  STATUS_CHIPS,
} from "./judge-assignments-display";
import { AssignmentList, StatusChips } from "./judge-assignments-view";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

// 12:00 ngày 20/12/2026 giờ Việt Nam.
const NOW = Date.parse("2026-12-20T05:00:00.000Z");

function item(overrides: Partial<JudgeAssignmentListItem> = {}): JudgeAssignmentListItem {
  return {
    assignmentId: "a1",
    competitionId: "c1",
    competitionName: "Hackathon DUT 2026",
    roundId: "r1",
    roundName: "Chung khảo",
    submissionId: "s1",
    teamName: "NeoTech",
    assignmentStatus: "ASSIGNED",
    scoreStatus: null,
    judgingDeadlineAt: "2026-12-22T10:00:00.000Z",
    linkWarning: false,
    ...overrides,
  };
}

describe("judge-assignments-display", () => {
  it("ghi hạn dạng HH:mm, dd/MM theo giờ Việt Nam và thêm năm khi khác năm", () => {
    expect(formatShortDateTime(Date.parse("2026-12-22T10:00:00.000Z"), NOW)).toBe("17:00, 22/12");
    expect(formatShortDateTime(Date.parse("2027-01-02T01:30:00.000Z"), NOW)).toBe(
      "08:30, 02/01/2027",
    );
  });

  it("gắn nhãn còn N ngày, sắp đến hạn và quá hạn; bài đã khóa không nhắc hạn", () => {
    expect(describeDeadline("2026-12-22T10:00:00.000Z", "ASSIGNED", NOW).badge).toEqual({
      label: "còn 2 ngày",
      tone: "info",
    });
    expect(describeDeadline("2026-12-20T15:00:00.000Z", "IN_PROGRESS", NOW).badge?.label).toBe(
      "Sắp đến hạn",
    );
    expect(describeDeadline("2026-12-19T15:00:00.000Z", "ASSIGNED", NOW).badge?.label).toBe(
      "Đã quá hạn chấm",
    );
    expect(describeDeadline("2026-12-30T15:00:00.000Z", "ASSIGNED", NOW).badge).toBeNull();
    expect(describeDeadline("2026-12-19T15:00:00.000Z", "LOCKED", NOW).badge).toBeNull();
    expect(describeDeadline(null, "ASSIGNED", NOW)).toEqual({ time: null, badge: null });
  });

  it("dùng nhãn Đã khóa điểm và nút theo trạng thái", () => {
    expect(describeJudgeStatus("LOCKED").label).toBe("Đã khóa điểm");
    expect(primaryActionLabel("ASSIGNED")).toBe("Chấm bài");
    expect(primaryActionLabel("IN_PROGRESS")).toBe("Chấm tiếp");
    expect(primaryActionLabel("LOCKED")).toBe("Xem");
    expect(STATUS_CHIPS.map((chip) => chip.label)).toEqual([
      "Cần chấm",
      "Đang chấm",
      "Đã khóa điểm",
      "Tất cả",
    ]);
  });
});

describe("AssignmentList", () => {
  it("không còn cột Liên kết, chỉ đánh dấu bài có liên kết lỗi ngay dưới tên đội", () => {
    const html = renderToStaticMarkup(
      <AssignmentList
        nowMs={NOW}
        items={[
          item(),
          item({ assignmentId: "a2", teamName: "Sông Hàn Labs", linkWarning: true }),
          item({ assignmentId: "a3", teamName: "EduBridge", assignmentStatus: "LOCKED" }),
        ]}
      />,
    );
    expect(html).not.toContain("Hợp lệ");
    expect(html).not.toContain(">Liên kết<");
    // Một lần ở bảng, một lần ở thẻ điện thoại.
    expect(html.match(/Cần kiểm tra liên kết/g)).toHaveLength(2);
    expect(html).toContain("17:00, 22/12");
    expect(html).toContain("còn 2 ngày");
    expect(html).toContain("Đã khóa điểm");
    expect(html).toContain('href="/judge/assignments/a3"');
    expect(html).toContain("ui-stagger");
    expect(html).toContain(" bài của EduBridge");
  });
});

describe("StatusChips", () => {
  it("chỉ ghi số trên chip đang chọn và đánh dấu aria-pressed", () => {
    const html = renderToStaticMarkup(
      <StatusChips active="ASSIGNED" total={5} onChange={() => undefined} />,
    );
    expect(html).toContain('role="group"');
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
    expect(html.match(/tabular-nums/g)).toHaveLength(1);
    expect(html).toContain(">5<");
  });

  it("không ghi số khi đang tải", () => {
    const html = renderToStaticMarkup(
      <StatusChips active="" total={null} onChange={() => undefined} />,
    );
    expect(html).not.toContain("tabular-nums");
  });
});
