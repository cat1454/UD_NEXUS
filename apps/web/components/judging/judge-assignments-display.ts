// Cách hiển thị danh sách bài được phân công (SC-32): nhãn trạng thái, nút chính, hạn chấm, thứ tự
// "nên chấm trước" và phím di chuyển giữa các hàng. Chỉ dùng cho judge-assignments-view; logic lọc
// và gọi API vẫn nằm ở lib/judging/assignments-model.
import { DEADLINE_WARNING_SECONDS } from "@/components/ui/countdown";
import type {
  JudgeAssignmentListItem,
  JudgeAssignmentStatus,
  JudgeAssignmentStatusFilter,
  JudgeScoreStatus,
} from "@/lib/judging/assignments-model";

export interface StatusChip {
  readonly value: JudgeAssignmentStatusFilter;
  readonly label: string;
}

/** Bộ lọc nhanh theo trạng thái, nối thẳng vào tham số `status` của API-110. */
export const STATUS_CHIPS: readonly StatusChip[] = [
  { value: "ASSIGNED", label: "Cần chấm" },
  { value: "IN_PROGRESS", label: "Đang chấm" },
  { value: "LOCKED", label: "Đã khóa điểm" },
  { value: "", label: "Tất cả" },
];

/**
 * Mã cho StatusBadge (nhóm màu theo design-system.md §6) kèm nhãn tiếng Việt. Bài được Ban tổ chức
 * mở khóa để chấm lại hiện một huy hiệu vàng riêng thay cho dòng chú thích nhỏ.
 */
export function describeJudgeStatus(
  status: JudgeAssignmentStatus,
  scoreStatus: JudgeScoreStatus | null = null,
): { readonly badgeStatus: string; readonly label: string } {
  if (status !== "LOCKED" && scoreStatus === "UNLOCKED") {
    return { badgeStatus: "NEEDS_INFO", label: "Được mở để chấm lại" };
  }
  switch (status) {
    case "ASSIGNED":
      return { badgeStatus: "PENDING", label: "Chưa chấm" };
    case "IN_PROGRESS":
      return { badgeStatus: "JUDGING", label: "Đang chấm" };
    case "LOCKED":
      return { badgeStatus: "LOCKED", label: "Đã khóa điểm" };
  }
}

export function primaryActionLabel(status: JudgeAssignmentStatus): string {
  switch (status) {
    case "ASSIGNED":
      return "Chấm bài";
    case "IN_PROGRESS":
      return "Chấm tiếp";
    case "LOCKED":
      return "Xem";
  }
}

/** Tên đầy đủ của nút mở phiếu chấm cho trình đọc màn hình, ví dụ "Chấm bài của NeoTech". */
export function actionAccessibleName(status: JudgeAssignmentStatus, teamName: string): string {
  switch (status) {
    case "ASSIGNED":
      return `Chấm bài của ${teamName}`;
    case "IN_PROGRESS":
      return `Chấm tiếp bài của ${teamName}`;
    case "LOCKED":
      return `Xem bài của ${teamName}`;
  }
}

/** normal: chữ thường; warning: dưới 72 giờ; overdue: đã quá hạn. */
export type TimeLeftTone = "normal" | "warning" | "overdue";

export interface DeadlineDisplay {
  /** "17:00, 22/12" (thêm năm khi khác năm hiện tại), hoặc null khi chưa đặt hạn. */
  readonly time: string | null;
  /** "Còn 2 ngày 5 giờ"; null khi chưa đặt hạn hoặc bài đã khóa điểm. */
  readonly timeLeft: { readonly label: string; readonly tone: TimeLeftTone } | null;
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WARNING_MS = DEADLINE_WARNING_SECONDS * 1000;
const TIME_ZONE = "Asia/Ho_Chi_Minh";

const partsFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

function vnParts(ms: number): Record<"hour" | "minute" | "day" | "month" | "year", string> {
  const parts = partsFormatter.formatToParts(new Date(ms));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    hour: pick("hour"),
    minute: pick("minute"),
    day: pick("day"),
    month: pick("month"),
    year: pick("year"),
  };
}

/** "HH:mm, dd/MM" theo giờ Việt Nam; thêm "/yyyy" khi khác năm với `nowMs`. */
export function formatShortDateTime(ms: number, nowMs: number = Date.now()): string {
  const target = vnParts(ms);
  const now = vnParts(nowMs);
  const date =
    target.year === now.year
      ? `${target.day}/${target.month}`
      : `${target.day}/${target.month}/${target.year}`;
  return `${target.hour}:${target.minute}, ${date}`;
}

/** "Còn 2 ngày 5 giờ", "Còn 6 giờ", "Còn 40 phút". Giờ lẻ chỉ ghi khi đã dưới 72 giờ. */
export function formatTimeLeft(remainingMs: number): string {
  if (remainingMs >= DAY_MS) {
    const days = Math.floor(remainingMs / DAY_MS);
    const hours = Math.floor((remainingMs % DAY_MS) / HOUR_MS);
    return remainingMs < WARNING_MS && hours > 0
      ? `Còn ${days} ngày ${hours} giờ`
      : `Còn ${days} ngày`;
  }
  if (remainingMs >= HOUR_MS) return `Còn ${Math.floor(remainingMs / HOUR_MS)} giờ`;
  return `Còn ${Math.max(1, Math.ceil(remainingMs / MINUTE_MS))} phút`;
}

export function describeDeadline(
  iso: string | null,
  status: JudgeAssignmentStatus,
  nowMs: number = Date.now(),
): DeadlineDisplay {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(ms)) return { time: null, timeLeft: null };
  const time = formatShortDateTime(ms, nowMs);
  if (status === "LOCKED") return { time, timeLeft: null };
  const remaining = ms - nowMs;
  if (remaining <= 0) return { time, timeLeft: { label: "Đã quá hạn chấm", tone: "overdue" } };
  return {
    time,
    timeLeft: {
      label: formatTimeLeft(remaining),
      tone: remaining < WARNING_MS ? "warning" : "normal",
    },
  };
}

function deadlineMs(item: JudgeAssignmentListItem): number {
  const ms = item.judgingDeadlineAt ? Date.parse(item.judgingDeadlineAt) : Number.NaN;
  return Number.isNaN(ms) ? Number.POSITIVE_INFINITY : ms;
}

/**
 * Thứ tự "nên chấm trước" trong trang đang xem: bài chưa khóa điểm lên trước, hạn gần trước, bài chưa
 * đặt hạn sau cùng; bài đã khóa điểm xuống cuối. Giữ nguyên thứ tự của API khi bằng nhau.
 */
export function sortForReview(
  items: readonly JudgeAssignmentListItem[],
): readonly JudgeAssignmentListItem[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => {
      const lockedA = a.item.assignmentStatus === "LOCKED" ? 1 : 0;
      const lockedB = b.item.assignmentStatus === "LOCKED" ? 1 : 0;
      if (lockedA !== lockedB) return lockedA - lockedB;
      if (!lockedA) {
        const diff = deadlineMs(a.item) - deadlineMs(b.item);
        if (diff !== 0 && !Number.isNaN(diff)) return diff;
      }
      return a.index - b.index;
    })
    .map(({ item }) => item);
}

/** Bài nên mở tiếp theo: bài chưa khóa điểm có hạn gần nhất, hoặc null khi không còn bài cần chấm. */
export function pickNextUp(
  items: readonly JudgeAssignmentListItem[],
): JudgeAssignmentListItem | null {
  const first = sortForReview(items)[0];
  return first !== undefined && first.assignmentStatus !== "LOCKED" ? first : null;
}

/** Vị trí hàng được focus sau khi bấm phím; null khi phím không dùng để di chuyển. */
export function nextRowIndex(current: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
    case "j":
      return Math.min(count - 1, current + 1);
    case "ArrowUp":
    case "k":
      return Math.max(0, current - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
