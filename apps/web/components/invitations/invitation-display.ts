// Câu chữ và định dạng của màn hình Nhận lời mời (SC-41). Chỉ dùng trong components/invitations.
import type { InvitationKind } from "@/lib/judging/api-client";

export function invitationBadgeLabel(kind: InvitationKind): string {
  switch (kind) {
    case "JUDGE":
      return "Lời mời làm giám khảo";
    case "ORGANIZER_MEMBER":
      return "Lời mời vào Ban tổ chức";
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
    case "MENTOR":
      return "Sau khi nhận lời mời, bạn mở các khung giờ cố vấn để đội thi đặt lịch.";
  }
}

const SOON_MS = 24 * 60 * 60 * 1000;

const formatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hourCycle: "h23",
});

/** "23:59, 27/12/2026" theo giờ Việt Nam, kèm cờ sắp hết hạn (dưới 24 giờ). */
export function describeExpiry(
  iso: string,
  nowMs: number = Date.now(),
): { readonly label: string; readonly soon: boolean } {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return { label: "Không xác định", soon: false };
  const parts = formatter.formatToParts(new Date(ms));
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  const label = `${pick("hour")}:${pick("minute")}, ${pick("day")}/${pick("month")}/${pick("year")}`;
  const remaining = ms - nowMs;
  return { label, soon: remaining > 0 && remaining < SOON_MS };
}
