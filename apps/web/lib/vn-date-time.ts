// Một định dạng ngày giờ cho giao diện: giờ Việt Nam, 24 giờ, ngày/tháng/năm đủ số.

const FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export interface VnDateTimeParts {
  readonly day: string;
  readonly month: string;
  readonly year: string;
  readonly hour: string;
  readonly minute: string;
}

/** Các phần của mốc thời gian theo giờ Việt Nam; null khi chuỗi không phải ngày. */
export function vnDateTimeParts(iso: string): VnDateTimeParts | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const parts = FORMATTER.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    day: pick("day"),
    month: pick("month"),
    year: pick("year"),
    hour: pick("hour"),
    minute: pick("minute"),
  };
}

/** "HH:mm dd/MM/yyyy"; null khi chuỗi không phải ngày. */
export function vnDateTimeText(iso: string): string | null {
  const p = vnDateTimeParts(iso);
  return p && `${p.hour}:${p.minute} ${p.day}/${p.month}/${p.year}`;
}

/** "dd/MM/yyyy"; null khi chuỗi không phải ngày. */
export function vnDateText(iso: string): string | null {
  const p = vnDateTimeParts(iso);
  return p && `${p.day}/${p.month}/${p.year}`;
}
