import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { JudgeAssignmentListItem } from "@/lib/judging/assignments-model";

import {
  describeDeadline,
  describeJudgeStatus,
  formatShortDateTime,
  formatTimeLeft,
  nextRowIndex,
  pickNextUp,
  primaryActionLabel,
  sortForReview,
  STATUS_CHIPS,
} from "./judge-assignments-display";
import {
  AssignmentList,
  AssignmentListSkeleton,
  NextUpCard,
  StatusChips,
} from "./judge-assignments-view";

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

  it("ghi thời gian còn lại bằng chữ Còn, chuyển vàng dưới 72 giờ và báo quá hạn", () => {
    expect(describeDeadline("2026-12-22T10:00:00.000Z", "ASSIGNED", NOW).timeLeft).toEqual({
      label: "Còn 2 ngày 5 giờ",
      tone: "warning",
    });
    expect(describeDeadline("2026-12-20T15:00:00.000Z", "IN_PROGRESS", NOW).timeLeft).toEqual({
      label: "Còn 10 giờ",
      tone: "warning",
    });
    expect(describeDeadline("2026-12-30T15:00:00.000Z", "ASSIGNED", NOW).timeLeft).toEqual({
      label: "Còn 10 ngày",
      tone: "normal",
    });
    expect(describeDeadline("2026-12-19T15:00:00.000Z", "ASSIGNED", NOW).timeLeft).toEqual({
      label: "Đã quá hạn chấm",
      tone: "overdue",
    });
    expect(describeDeadline("2026-12-19T15:00:00.000Z", "LOCKED", NOW).timeLeft).toBeNull();
    expect(describeDeadline(null, "ASSIGNED", NOW)).toEqual({ time: null, timeLeft: null });
    expect(formatTimeLeft(40 * 60 * 1000)).toBe("Còn 40 phút");
    expect(formatTimeLeft(10 * 1000)).toBe("Còn 1 phút");
  });

  it("bài được mở để chấm lại có huy hiệu vàng riêng", () => {
    expect(describeJudgeStatus("IN_PROGRESS", "UNLOCKED")).toEqual({
      badgeStatus: "NEEDS_INFO",
      label: "Được mở để chấm lại",
    });
    expect(describeJudgeStatus("LOCKED", "LOCKED").badgeStatus).toBe("LOCKED");
    expect(describeJudgeStatus("ASSIGNED").badgeStatus).toBe("PENDING");
  });

  it("xếp bài chưa khóa có hạn gần lên đầu, bài đã khóa xuống cuối và chọn bài nên chấm tiếp", () => {
    const items = [
      item({ assignmentId: "locked", assignmentStatus: "LOCKED", judgingDeadlineAt: null }),
      item({ assignmentId: "later", judgingDeadlineAt: "2026-12-28T10:00:00.000Z" }),
      item({ assignmentId: "none", judgingDeadlineAt: null }),
      item({ assignmentId: "soon", judgingDeadlineAt: "2026-12-21T10:00:00.000Z" }),
    ];
    expect(sortForReview(items).map((row) => row.assignmentId)).toEqual([
      "soon",
      "later",
      "none",
      "locked",
    ]);
    expect(pickNextUp(items)?.assignmentId).toBe("soon");
    expect(pickNextUp([item({ assignmentStatus: "LOCKED" })])).toBeNull();
    expect(pickNextUp([])).toBeNull();
  });

  it("di chuyển giữa các hàng bằng phím mũi tên, j k, Home và End", () => {
    expect(nextRowIndex(0, "ArrowDown", 3)).toBe(1);
    expect(nextRowIndex(2, "ArrowDown", 3)).toBe(2);
    expect(nextRowIndex(0, "ArrowUp", 3)).toBe(0);
    expect(nextRowIndex(1, "k", 3)).toBe(0);
    expect(nextRowIndex(1, "j", 3)).toBe(2);
    expect(nextRowIndex(1, "Home", 3)).toBe(0);
    expect(nextRowIndex(0, "End", 3)).toBe(2);
    expect(nextRowIndex(0, "Enter", 3)).toBeNull();
    expect(nextRowIndex(0, "ArrowDown", 0)).toBeNull();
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
  const html = renderToStaticMarkup(
    <AssignmentList
      nowMs={NOW}
      items={[
        item({ assignmentId: "a3", teamName: "EduBridge", assignmentStatus: "LOCKED" }),
        item(),
        item({
          assignmentId: "a2",
          teamName: "Sông Hàn Labs",
          linkWarning: true,
          assignmentStatus: "IN_PROGRESS",
          scoreStatus: "UNLOCKED",
        }),
      ]}
    />,
  );

  it("không còn cột Đường dẫn, chỉ đánh dấu bài có đường dẫn lỗi ngay dưới tên đội", () => {
    expect(html).not.toContain("Hợp lệ");
    expect(html).not.toContain(">Đường dẫn<");
    // Một lần ở bảng, một lần ở thẻ điện thoại.
    expect(html.match(/Cần kiểm tra đường dẫn/g)).toHaveLength(2);
    expect(html).toContain("ui-stagger");
  });

  it("ghi hạn kèm GMT+7 và thời gian còn lại bằng chữ Còn", () => {
    expect(html).toContain("Hạn chấm (GMT+7)");
    expect(html).toContain("Hạn chấm 17:00, 22/12 (GMT+7)");
    expect(html).toContain("Còn 2 ngày 5 giờ");
    // 12 px chỉ dành cho nhãn huy hiệu (StatusBadge có data-tone).
    expect(
      html.replace(/<span data-status="[^"]*" data-tone="[^"]*" class="[^"]*"/g, ""),
    ).not.toContain("text-xs");
  });

  it("cả hàng là một liên kết có tên rõ ràng, tên đội chỉ xuất hiện một lần mỗi hàng", () => {
    expect(html).toContain('href="/judge/assignments/a3"');
    expect(html).toContain('aria-label="Xem bài của EduBridge"');
    expect(html).toContain('aria-label="Chấm bài của NeoTech"');
    expect(html).toContain('aria-label="Chấm tiếp bài của Sông Hàn Labs"');
    expect(html).toContain("after:absolute");
    expect(html).toContain("data-row-link");
    // Một lần ở bảng, một lần ở thẻ điện thoại; không còn chữ ẩn lặp tên đội.
    expect(html.match(/>NeoTech</g)).toHaveLength(2);
    expect(html).not.toContain(" bài của NeoTech<");
  });

  it("bài mở lại dùng huy hiệu có biểu tượng thay cho dòng chữ nhỏ", () => {
    expect(html).toContain("Được mở để chấm lại");
    expect(html).toContain('data-status="NEEDS_INFO"');
    expect(html).not.toContain("Ban tổ chức đã mở khóa");
  });

  it("đưa bài đã khóa điểm xuống cuối", () => {
    expect(html.indexOf(">NeoTech<")).toBeLessThan(html.indexOf(">EduBridge<"));
  });
});

describe("NextUpCard", () => {
  it("gợi ý bài nên chấm tiếp với một nút chính và hạn GMT+7", () => {
    const html = renderToStaticMarkup(<NextUpCard row={item()} nowMs={NOW} />);
    expect(html).toContain("Nên chấm tiếp");
    expect(html).toContain("NeoTech");
    expect(html).toContain("(GMT+7)");
    expect(html).toContain("bg-primary");
    expect(html).toContain('href="/judge/assignments/a1"');
  });
});

describe("AssignmentListSkeleton", () => {
  it("có nhãn cho trình đọc màn hình và khung cho cả bảng lẫn thẻ", () => {
    const html = renderToStaticMarkup(<AssignmentListSkeleton />);
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Đang tải danh sách bài được phân công");
    expect(html).toContain("md:hidden");
    expect(html).toContain("motion-reduce:animate-none");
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
