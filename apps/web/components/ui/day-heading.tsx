// Tiêu đề ngày của danh sách gom theo hạn: "Ngày mai / Thứ Ba".
import { vnDayLabel } from "./vn-date";

export function DayHeading({ iso, nowMs }: { readonly iso: string; readonly nowMs: number }) {
  const label = vnDayLabel(iso, nowMs);
  if (label === null) return null;
  return (
    <p className="text-base">
      <time dateTime={iso} className="font-semibold text-text">
        {label.day}
      </time>
      <span className="text-muted">
        <span aria-hidden="true"> / </span>
        {label.weekday}
      </span>
    </p>
  );
}
