// Mô hình thuần dùng chung cho ba khung trò chuyện: phòng thảo luận 8 phút, kênh 7 ngày sau phiên ghép
// đội và kênh 72 giờ từ Bảng tin. Giờ luôn theo giờ Việt Nam, mỗi tin chỉ ghi HH:mm, ngày tách bằng dải
// "Hôm nay"/"Hôm qua"/"Thứ…, dd/MM".

const VN_TIME_ZONE = "Asia/Ho_Chi_Minh";
const DAY_MS = 86_400_000;

/** Lý do báo cáo tin nhắn, dùng chung cho mọi kênh có API báo cáo. */
export const CHAT_REPORT_REASONS = [
  { value: "HARASSMENT", label: "Quấy rối hoặc ngôn từ xúc phạm" },
  { value: "PERSONAL_INFO", label: "Cố tình tiết lộ thông tin cá nhân" },
  { value: "SPAM", label: "Tin rác hoặc lặp nội dung" },
  { value: "IDEA_THEFT", label: "Nghi ngờ sao chép ý tưởng" },
  { value: "INAPPROPRIATE", label: "Nội dung không phù hợp" },
  { value: "OTHER", label: "Lý do khác" },
] as const;

export type ChatReportReason = (typeof CHAT_REPORT_REASONS)[number]["value"];

export const CHAT_MESSAGE_MAX_LENGTH = 1000;

/** Một tin nhắn đã chuẩn hóa để khung chat hiển thị, không phụ thuộc nguồn dữ liệu. */
export interface ChatMessageView {
  readonly id: string;
  readonly text: string;
  /** Tên hiển thị của người gửi: bí danh, "Bạn" hoặc "Hệ thống". */
  readonly author: string;
  readonly isMine: boolean;
  readonly isSystem?: boolean;
  readonly createdAt: string;
  readonly pinned?: boolean;
}

export interface ChatDayGroup {
  readonly key: string;
  readonly label: string;
  readonly messages: readonly ChatMessageView[];
}

const dayKeyFormatter = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: VN_TIME_ZONE,
});

const clockFormatter = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: VN_TIME_ZONE,
});

const dayLabelFormatter = new Intl.DateTimeFormat("vi-VN", {
  weekday: "long",
  day: "2-digit",
  month: "2-digit",
  timeZone: VN_TIME_ZONE,
});

const dayLabelWithYearFormatter = new Intl.DateTimeFormat("vi-VN", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  timeZone: VN_TIME_ZONE,
});

const dateTimeFormatter = new Intl.DateTimeFormat("vi-VN", {
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  hour12: false,
  timeZone: VN_TIME_ZONE,
});

/** Khóa ngày dạng yyyy-mm-dd theo giờ Việt Nam; chuỗi rỗng khi mốc không hợp lệ. */
export function vnDayKey(input: string | number): string {
  const ms = typeof input === "number" ? input : Date.parse(input);
  if (!Number.isFinite(ms)) return "";
  return dayKeyFormatter.format(ms);
}

/** Giờ ngắn HH:mm theo giờ Việt Nam. */
export function formatChatClock(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return clockFormatter.format(ms);
}

/** "HH:mm, dd/MM" theo giờ Việt Nam, không kèm "(GMT+7)". */
export function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const parts = dateTimeFormatter.formatToParts(ms);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("hour")}:${get("minute")}, ${get("day")}/${get("month")}`;
}

/** Hạn chót "HH:mm, dd/MM (GMT+7)": hạn luôn ghi rõ múi giờ (design-system.md §11). */
export function formatDeadline(iso: string | null | undefined): string {
  const text = formatShortDateTime(iso);
  return text ? `${text} (GMT+7)` : "";
}

/** Nhãn dải ngày: Hôm nay, Hôm qua, "Thứ Hai, 21/12" hoặc "21/12/2025" khi khác năm. */
export function formatDayLabel(dayKey: string, nowMs: number): string {
  if (!dayKey) return "";
  const today = vnDayKey(nowMs);
  if (dayKey === today) return "Hôm nay";
  if (dayKey === vnDayKey(nowMs - DAY_MS)) return "Hôm qua";
  // Giữa trưa giờ Việt Nam để định dạng lại đúng ngày dù máy khách ở múi giờ nào.
  const ms = Date.parse(`${dayKey}T12:00:00+07:00`);
  if (!Number.isFinite(ms)) return dayKey;
  if (dayKey.slice(0, 4) !== today.slice(0, 4)) return dayLabelWithYearFormatter.format(ms);
  const label = dayLabelFormatter.format(ms);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** Gom tin theo ngày giờ Việt Nam, giữ nguyên thứ tự đầu vào (đã sắp tăng dần theo thời gian). */
export function groupMessagesByDay(
  messages: readonly ChatMessageView[],
  nowMs: number,
): ChatDayGroup[] {
  const groups: { key: string; label: string; messages: ChatMessageView[] }[] = [];
  for (const message of messages) {
    const key = vnDayKey(message.createdAt);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.messages.push(message);
    } else {
      groups.push({ key, label: formatDayLabel(key, nowMs), messages: [message] });
    }
  }
  return groups;
}

/** Tin nối tiếp cùng người gửi trong 5 phút thì không lặp lại tên và ảnh đại diện. */
export function isContinuation(
  previous: ChatMessageView | undefined,
  current: ChatMessageView,
): boolean {
  if (!previous || previous.isSystem || current.isSystem) return false;
  if (previous.author !== current.author || previous.isMine !== current.isMine) return false;
  const gap = Date.parse(current.createdAt) - Date.parse(previous.createdAt);
  return Number.isFinite(gap) && gap >= 0 && gap <= 5 * 60_000;
}

/** Người dùng đang ở gần cuối luồng tin (trong `threshold` px) thì tự cuộn theo tin mới. */
export function isNearBottom(
  metrics: {
    readonly scrollHeight: number;
    readonly clientHeight: number;
    readonly scrollTop: number;
  },
  threshold = 96,
): boolean {
  return metrics.scrollHeight - metrics.clientHeight - metrics.scrollTop <= threshold;
}

/** Hai chữ cái đầu của bí danh để làm ảnh đại diện: "Cú Công nghệ" → "CC". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0]!)[0] ?? "";
  const second = words.length > 1 ? (Array.from(words[1]!)[0] ?? "") : "";
  return (first + second).toLocaleUpperCase("vi-VN");
}

const ALIAS_AVATAR_TONES = [
  "bg-primary-subtle text-primary",
  "bg-info-subtle text-info",
  "bg-success-subtle text-success",
  "bg-warning-subtle text-warning",
] as const;

/** Chọn màu nền/chữ pastel WCAG-AA cố định theo bí danh (không dùng màu tím --color-system). */
export function aliasAvatarTone(name: string): string {
  let hash = 0;
  for (const ch of name.trim()) hash = (hash * 31 + (ch.codePointAt(0) ?? 0)) >>> 0;
  return ALIAS_AVATAR_TONES[hash % ALIAS_AVATAR_TONES.length]!;
}

export function codePointLength(text: string): number {
  return Array.from(text).length;
}

export type TimeLeftTone = "normal" | "warning" | "expired";

export interface TimeLeftSnapshot {
  /** Câu ngắn để ghép sau nguồn: "còn 9 giờ", "còn 2 ngày", "đã hết hạn". */
  readonly text: string;
  /** Phần trăm thời gian còn lại 0–100 cho thanh mảnh; `null` khi không đủ dữ liệu. */
  readonly percent: number | null;
  readonly tone: TimeLeftTone;
}

/** Thời gian còn lại dạng ngắn, làm tròn xuống theo đơn vị lớn nhất có nghĩa. */
export function formatShortRemaining(remainingMs: number): string {
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "đã hết hạn";
  const minutes = Math.ceil(remainingMs / 60_000);
  if (minutes >= 48 * 60) return `còn ${Math.floor(minutes / (24 * 60))} ngày`;
  if (minutes >= 24 * 60) {
    const hours = Math.floor((minutes - 24 * 60) / 60);
    return hours > 0 ? `còn 1 ngày ${hours} giờ` : "còn 1 ngày";
  }
  if (minutes >= 60) return `còn ${Math.floor(minutes / 60)} giờ`;
  return `còn ${minutes} phút`;
}

/** Chữ hiển thị của đồng hồ: luôn mở đầu bằng "Còn" (viết hoa) khi còn hạn. */
export function timeLeftLabel(snapshot: TimeLeftSnapshot): string {
  if (snapshot.tone === "expired") return "Đã hết hạn";
  return snapshot.text.charAt(0).toLocaleUpperCase("vi-VN") + snapshot.text.slice(1);
}

/**
 * Thời gian còn lại của một kênh hoặc yêu cầu để vẽ nhãn và thanh mảnh.
 * `totalMs` là độ dài cả giai đoạn (72 giờ, 7 ngày…); dưới `warningMs` chuyển màu cảnh báo. Đồng hồ
 * không dùng màu đỏ (design-system.md §11): chữ thường, rồi màu cảnh báo khi sắp hết.
 */
export function describeTimeLeft(
  expiresAtIso: string | null | undefined,
  totalMs: number,
  nowMs: number,
  warningMs = 12 * 3_600_000,
): TimeLeftSnapshot | null {
  if (!expiresAtIso || nowMs <= 0) return null;
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) return null;
  const remainingMs = expiresMs - nowMs;
  if (remainingMs <= 0) return { text: "đã hết hạn", percent: 0, tone: "expired" };
  const percent =
    totalMs > 0 ? Math.min(100, Math.max(2, Math.round((remainingMs / totalMs) * 100))) : null;
  const tone: TimeLeftTone = remainingMs <= warningMs ? "warning" : "normal";
  return { text: formatShortRemaining(remainingMs), percent, tone };
}
