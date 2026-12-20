// Cách hiển thị danh sách bài được phân công (SC-32): nhãn trạng thái, nút chính và hạn chấm.
// Chỉ dùng cho judge-assignments-view; logic lọc và gọi API vẫn nằm ở lib/judging/assignments-model.
import type {
  JudgeAssignmentStatus,
  JudgeAssignmentStatusFilter,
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

export function describeJudgeStatus(status: JudgeAssignmentStatus): {
  readonly badgeStatus: string;
  readonly label: string;
} {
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

export type DeadlineTone = "danger" | "warning" | "info";

export interface DeadlineDisplay {
  /** "17:00, 22/12" (thêm năm khi khác năm hiện tại), hoặc null khi chưa đặt hạn. */
  readonly time: string | null;
  readonly badge: { readonly label: string; readonly tone: DeadlineTone } | null;
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Chỉ nhắc "còn N ngày" khi hạn đã gần, để danh sách không bị nhiễu. */
const COUNTDOWN_DAYS = 3;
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

export function describeDeadline(
  iso: string | null,
  status: JudgeAssignmentStatus,
  nowMs: number = Date.now(),
): DeadlineDisplay {
  const ms = iso ? Date.parse(iso) : Number.NaN;
  if (Number.isNaN(ms)) return { time: null, badge: null };
  const time = formatShortDateTime(ms, nowMs);
  if (status === "LOCKED") return { time, badge: null };
  const remaining = ms - nowMs;
  if (remaining <= 0) return { time, badge: { label: "Đã quá hạn chấm", tone: "danger" } };
  if (remaining < DAY_MS) return { time, badge: { label: "Sắp đến hạn", tone: "warning" } };
  const days = Math.floor(remaining / DAY_MS);
  if (days <= COUNTDOWN_DAYS) return { time, badge: { label: `còn ${days} ngày`, tone: "info" } };
  return { time, badge: null };
}
