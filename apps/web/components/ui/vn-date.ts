// Ngày giờ GMT+7 cho khối ngày và dải lịch. Việt Nam không đổi giờ mùa nên cộng thẳng 7 giờ.
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

export interface VnDateParts {
  readonly day: number;
  readonly month: number;
  /** Giờ dạng 20:00. */
  readonly time: string;
}

/** Trả `null` khi chuỗi thời gian không hợp lệ. */
export function vnDateParts(iso: string): VnDateParts | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms + VN_OFFSET_MS);
  return {
    day: date.getUTCDate(),
    month: date.getUTCMonth() + 1,
    time: date.toISOString().slice(11, 16),
  };
}

/** Số thứ tự ngày theo lịch Việt Nam, để so hai mốc có cùng ngày hay không. */
export function vnDayIndex(ms: number): number {
  return Math.floor((ms + VN_OFFSET_MS) / DAY_MS);
}

export interface VnCalendarDay {
  readonly index: number;
  readonly day: number;
  readonly month: number;
  readonly weekday: (typeof WEEKDAYS)[number];
}

export function vnCalendarDays(fromMs: number, count: number): VnCalendarDay[] {
  const first = vnDayIndex(fromMs);
  return Array.from({ length: count }, (_, offset) => {
    const index = first + offset;
    const date = new Date(index * DAY_MS);
    return {
      index,
      day: date.getUTCDate(),
      month: date.getUTCMonth() + 1,
      weekday: WEEKDAYS[date.getUTCDay()] ?? "CN",
    };
  });
}

const LONG_WEEKDAYS = [
  "Chủ Nhật",
  "Thứ Hai",
  "Thứ Ba",
  "Thứ Tư",
  "Thứ Năm",
  "Thứ Sáu",
  "Thứ Bảy",
] as const;

/** Nhãn ngày cho tiêu đề nhóm: "Hôm nay", "Ngày mai" hoặc "5 tháng 1, 2027", kèm thứ trong tuần. */
export function vnDayLabel(iso: string, nowMs: number): { day: string; weekday: string } | null {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms + VN_OFFSET_MS);
  const distance = vnDayIndex(ms) - vnDayIndex(nowMs);
  const full = `${date.getUTCDate()} tháng ${date.getUTCMonth() + 1}, ${date.getUTCFullYear()}`;
  return {
    day: distance === 0 ? "Hôm nay" : distance === 1 ? "Ngày mai" : full,
    weekday: LONG_WEEKDAYS[date.getUTCDay()] ?? "",
  };
}

export interface DayGroup<T> {
  readonly key: number;
  readonly iso: string;
  readonly items: readonly T[];
}

/** Gom các mục liền nhau cùng ngày; `null` khi danh sách không xếp theo ngày (một ngày bị tách đôi). */
export function groupByVnDay<T>(
  items: readonly T[],
  isoOf: (item: T) => string,
): readonly DayGroup<T>[] | null {
  const groups: { key: number; iso: string; items: T[] }[] = [];
  for (const item of items) {
    const iso = isoOf(item);
    const key = vnDayIndex(Date.parse(iso));
    const last = groups.at(-1);
    if (last?.key === key) last.items.push(item);
    else if (groups.some((group) => group.key === key)) return null;
    else groups.push({ key, iso, items: [item] });
  }
  return groups;
}
