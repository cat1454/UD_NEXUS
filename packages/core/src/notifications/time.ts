const parts = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Giờ Việt Nam để ghi trong nội dung thông báo và thư, vd. "22:15 ngày 24/12/2026 (GMT+7)". */
export function formatNotificationTime(at: Date): string {
  const value = Object.fromEntries(parts.formatToParts(at).map((p) => [p.type, p.value]));
  return `${value.hour}:${value.minute} ngày ${value.day}/${value.month}/${value.year} (GMT+7)`;
}
