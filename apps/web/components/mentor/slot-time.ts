// Định dạng và chuyển đổi mốc thời gian khung giờ cố vấn theo giờ Việt Nam (UTC+7, 24 giờ).

import { vnDateTimeParts, vnDateTimeText } from "@/lib/vn-date-time";

/** Hiển thị mốc ISO dạng "HH:mm dd/MM/yyyy" theo giờ Việt Nam (24 giờ). */
export function formatDateTime(iso: string): string {
  return vnDateTimeText(iso) ?? iso;
}

/** Chuyển mốc ISO sang giá trị `datetime-local` theo giờ Việt Nam (+07:00). */
export function toDatetimeLocalValue(iso: string): string {
  const p = vnDateTimeParts(iso);
  return p ? `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}` : "";
}

/** Diễn giải giá trị `datetime-local` như giờ Việt Nam (+07:00) và trả chuỗi ISO. */
export function parseLocalDateTimeIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(`${trimmed}+07:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

/** Gợi ý hiển thị dưới ô `datetime-local` khi giá trị hợp lệ. */
export function formatDatetimeLocalHint(value: string): string | undefined {
  const iso = parseLocalDateTimeIso(value);
  if (!iso) return undefined;
  return `Giờ Việt Nam: ${formatDateTime(iso)}`;
}
