// Dải lịch ba tuần (design-system.md §13): mỗi ngày một ô, ngày có hạn mang dấu. Hình dạng của dấu phân
// biệt loại hạn, không chỉ dựa vào màu; tên từng hạn có trong chữ ẩn cho trình đọc màn hình.
import { cx } from "./cx";
import { vnCalendarDays, vnDayIndex } from "./vn-date";

const STRIP_DAYS = 21;

export interface DeadlineStripEntry {
  readonly key: string;
  readonly iso: string;
  readonly label: string;
  /** "mine": hạn của đội mình (ô đặc); "open": hạn đăng ký (vòng tròn rỗng). */
  readonly kind: "mine" | "open";
  /** Màu riêng của cuộc thi. */
  readonly color: string;
}

export interface DeadlineStripProps {
  readonly label: string;
  readonly nowMs: number;
  readonly entries: readonly DeadlineStripEntry[];
}

const MARK: Record<DeadlineStripEntry["kind"], string> = {
  mine: "size-2.5 border-2",
  open: "size-2.5 rounded-full border-2",
};

export function DeadlineStrip({ label, nowMs, entries }: DeadlineStripProps) {
  const days = vnCalendarDays(nowMs, STRIP_DAYS);
  const today = days[0]?.index;
  return (
    <section aria-label={label} className="flex flex-col gap-2">
      <div
        role="region"
        aria-label={`${label}, cuộn ngang được`}
        tabIndex={0}
        className="overflow-x-auto border-t-2 border-b border-t-text border-b-border"
      >
        <ol className="flex min-w-[64rem]">
          {days.map(({ index, day, month, weekday }) => {
            const due = entries.filter((entry) => vnDayIndex(Date.parse(entry.iso)) === index);
            const isToday = index === today;
            return (
              <li
                key={index}
                aria-current={isToday ? "date" : undefined}
                className={cx("relative flex-1 pt-2 pb-2.5 text-center", isToday && "bg-accent")}
              >
                <span className={cx("block text-xs", isToday ? "text-text" : "text-muted")}>
                  {weekday}
                </span>
                <span
                  className={cx(
                    "ui-num block text-xl font-semibold",
                    due.length === 0 && !isToday && "text-muted",
                  )}
                >
                  {day}
                </span>
                <span
                  className={cx(
                    "block h-5 text-xs whitespace-nowrap",
                    isToday ? "text-text" : "text-muted",
                  )}
                >
                  {isToday ? "Hôm nay" : day === 1 ? `Tháng ${month}` : ""}
                </span>
                <span aria-hidden="true" className="flex h-3 items-center justify-center gap-1">
                  {due.map((entry) => (
                    <span
                      key={entry.key}
                      title={entry.label}
                      className={MARK[entry.kind]}
                      style={{
                        borderColor: entry.color,
                        backgroundColor: entry.kind === "mine" ? entry.color : undefined,
                      }}
                    />
                  ))}
                </span>
                {due.length > 0 && (
                  <span className="sr-only">{due.map((entry) => entry.label).join("; ")}</span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
      <p aria-hidden="true" className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
        <span className="inline-flex items-center gap-2">
          <span className={cx(MARK.mine, "border-text bg-text")} /> Hạn nộp bài của đội bạn
        </span>
        <span className="inline-flex items-center gap-2">
          <span className={cx(MARK.open, "border-text")} /> Hạn đăng ký cuộc thi
        </span>
      </p>
    </section>
  );
}
