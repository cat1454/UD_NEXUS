// Câu chữ và định dạng của màn hình Nhận lời mời (SC-41). Chỉ dùng trong components/invitations.
import { DEADLINE_WARNING_SECONDS } from "@/components/ui/countdown";
import type { InvitationKind } from "@/lib/judging/api-client";

export function invitationBadgeLabel(kind: InvitationKind): string {
  switch (kind) {
    case "JUDGE":
      return "Lời mời làm giám khảo";
    case "ORGANIZER_MEMBER":
      return "Lời mời vào Ban tổ chức";
    case "COMPETITION_STAFF":
      return "Lời mời vào Ban tổ chức cuộc thi";
    case "MENTOR":
      return "Lời mời làm cố vấn chuyên môn";
  }
}

/** Một câu nói rõ việc xảy ra sau khi chấp nhận. */
export function invitationNextStepSentence(kind: InvitationKind): string {
  switch (kind) {
    case "JUDGE":
      return "Sau khi nhận lời mời, bạn khai báo xung đột lợi ích, rồi Ban tổ chức mới phân bài cho bạn chấm.";
    case "ORGANIZER_MEMBER":
      return "Sau khi nhận lời mời, bạn có thể cùng đơn vị tổ chức quản lý cuộc thi ngay.";
    case "COMPETITION_STAFF":
      return "Sau khi nhận lời mời, bạn quản lý được đúng cuộc thi này, không thấy các cuộc thi khác của đơn vị.";
    case "MENTOR":
      return "Sau khi nhận lời mời, bạn mở các khung giờ cố vấn để đội thi đặt lịch.";
  }
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WARNING_MS = DEADLINE_WARNING_SECONDS * 1000;

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

export interface ExpiryDisplay {
  /** "23:59, 27/12/2026 (GMT+7)" theo giờ Việt Nam. */
  readonly label: string;
  /** "Còn 7 ngày", "Còn 5 giờ"; null khi không đọc được hạn. */
  readonly timeLeft: string | null;
  /** normal: chữ thường; warning: dưới 72 giờ; expired: đã quá hạn. */
  readonly tone: "normal" | "warning" | "expired";
}

/** Hạn của lời mời: mốc giờ có nhãn GMT+7 và thời gian còn lại, chuyển vàng khi dưới 72 giờ. */
export function describeExpiry(iso: string, nowMs: number = Date.now()): ExpiryDisplay {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return { label: "Không xác định", timeLeft: null, tone: "normal" };
  const parts = formatter.formatToParts(new Date(ms));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const label = `${pick("hour")}:${pick("minute")}, ${pick("day")}/${pick("month")}/${pick("year")} (GMT+7)`;
  const remaining = ms - nowMs;
  if (remaining <= 0) return { label, timeLeft: "Đã hết hạn", tone: "expired" };
  const timeLeft =
    remaining >= DAY_MS
      ? `Còn ${Math.floor(remaining / DAY_MS)} ngày`
      : remaining >= HOUR_MS
        ? `Còn ${Math.floor(remaining / HOUR_MS)} giờ`
        : `Còn ${Math.max(1, Math.ceil(remaining / MINUTE_MS))} phút`;
  return { label, timeLeft, tone: remaining < WARNING_MS ? "warning" : "normal" };
}

/** Chữ cái đầu của tên cuối (kiểu tên Việt), dùng cho ô tài khoản đang đăng nhập. */
export function accountInitial(fullName: string, email: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  const source = words.at(-1) ?? email.trim();
  return (source.charAt(0) || "?").toLocaleUpperCase("vi-VN");
}
