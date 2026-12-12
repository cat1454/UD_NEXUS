// Các trạng thái màn hình dùng chung (05-thiet-ke-ui.md §5.1, design-system.md §7, §10):
// - LoadingSkeleton: khung xương cùng kích thước nội dung thật, không dùng vòng quay toàn trang;
//   hoạt ảnh giới hạn 3 chu kỳ (4,5 giây < trần 5 giây của design-system.md §7) và tắt khi reduced-motion.
// - EmptyState: thông điệp trống nêu lý do kèm một hành động tiếp theo.
// - NotFoundState: trang chung "Không tìm thấy nội dung" cho cả 403 và 404 (chống dò tài nguyên QT10).
// - GatedContent: khối Thông tin nội bộ viền nét đứt kèm biểu tượng ổ khóa cho vùng giới hạn quyền.
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "./cx";
import { hasContent } from "./has-content";
import { Icon, type IconName } from "./icons";

export type SkeletonVariant = "card" | "lines" | "table";

export interface LoadingSkeletonProps {
  readonly variant?: SkeletonVariant;
  /** Số khối hoặc số dòng khung xương (mặc định 3). */
  readonly count?: number;
  /** Nhãn thông báo cho trình đọc màn hình. */
  readonly label?: string;
  readonly className?: string;
}

const PULSE_BOUNDED = "animate-[pulse_1.5s_ease-in-out_3] motion-reduce:animate-none";

export function LoadingSkeleton({
  variant = "card",
  count = 3,
  label = "Đang tải nội dung",
  className,
}: LoadingSkeletonProps) {
  const safeCount = Math.min(Math.max(Math.trunc(count), 1), 10);
  const indices = Array.from({ length: safeCount }, (_, index) => index);

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cx("flex flex-col gap-3", className)}
    >
      <span className="sr-only">{label}</span>
      {variant === "card" && (
        <div aria-hidden="true" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {indices.map((index) => (
            <div
              key={index}
              className="flex flex-col gap-3.5 rounded-2xl border border-border bg-surface p-5 shadow-sm"
            >
              <div className={cx("h-6 w-3/4 rounded-md bg-surface-sunken", PULSE_BOUNDED)} />
              <div className={cx("h-4 w-full rounded-sm bg-surface-sunken", PULSE_BOUNDED)} />
              <div className={cx("h-4 w-2/3 rounded-sm bg-surface-sunken", PULSE_BOUNDED)} />
              <div className="mt-2 border-t border-border pt-3.5">
                <div className={cx("h-4 w-1/2 rounded-sm bg-surface-sunken", PULSE_BOUNDED)} />
              </div>
            </div>
          ))}
        </div>
      )}
      {variant === "lines" && (
        <div aria-hidden="true" className="flex flex-col gap-2.5">
          {indices.map((index) => (
            <div
              key={index}
              className={cx(
                "h-4 rounded-sm bg-surface-sunken",
                index === safeCount - 1 ? "w-2/3" : "w-full",
                PULSE_BOUNDED,
              )}
            />
          ))}
        </div>
      )}
      {variant === "table" && (
        <div
          aria-hidden="true"
          className="flex flex-col gap-2.5 rounded-2xl border border-border bg-surface p-5 shadow-sm"
        >
          <div className={cx("h-5 w-1/3 rounded-sm bg-surface-sunken", PULSE_BOUNDED)} />
          {indices.map((index) => (
            <div
              key={index}
              className={cx("h-10 w-full rounded-md bg-surface-sunken", PULSE_BOUNDED)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export interface EmptyStateProps {
  readonly title: ReactNode;
  /** Lý do danh sách đang trống hoặc gợi ý bước tiếp theo. */
  readonly description?: ReactNode;
  /** Hành động tiếp theo (ví dụ nút "Tạo đội" hoặc "Xóa bộ lọc"). */
  readonly action?: ReactNode;
  readonly icon?: IconName;
  readonly headingLevel?: 2 | 3 | 4;
  readonly className?: string;
}

export function EmptyState({
  title,
  description,
  action,
  icon = "inbox",
  headingLevel = 3,
  className,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={cx(
        "flex flex-col items-start gap-4 rounded-2xl border border-border bg-surface p-6 shadow-sm",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-muted"
      >
        <Icon name={icon} className="size-5" />
      </span>
      <div className="flex flex-col gap-1.5">
        <Heading className="text-lg text-text">{title}</Heading>
        {hasContent(description) && <p className="text-muted">{description}</p>}
      </div>
      {hasContent(action) && <div className="pt-1">{action}</div>}
    </div>
  );
}

export interface NotFoundStateProps {
  /** Mặc định "Không tìm thấy nội dung" dùng chung cho cả 403 lẫn 404 (05-thiet-ke-ui.md §5.1). */
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  /** Đường dẫn quay về trang chính của vai trò hiện tại. */
  readonly backHref?: Route;
  readonly backLabel?: ReactNode;
  /** Ghi đè khu vực hành động khi cần nút tùy chỉnh thay cho liên kết mặc định. */
  readonly action?: ReactNode;
  readonly headingLevel?: 1 | 2 | 3;
  readonly className?: string;
}

export function NotFoundState({
  title = "Không tìm thấy nội dung",
  description = "Nội dung không tồn tại hoặc bạn không thuộc phạm vi được xem.",
  backHref = "/",
  backLabel = "Về trang chính",
  action,
  headingLevel = 2,
  className,
}: NotFoundStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={cx(
        "flex flex-col items-start gap-4 rounded-2xl border border-border bg-surface p-6 shadow-sm",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-muted"
      >
        <Icon name="lock" className="size-5" />
      </span>
      <div className="flex flex-col gap-1.5">
        <Heading className="text-xl text-text">{title}</Heading>
        {hasContent(description) && <p className="text-muted">{description}</p>}
      </div>
      <div className="pt-1">
        {hasContent(action) ? (
          action
        ) : (
          <Link
            href={backHref}
            className={cx(
              "inline-flex min-h-touch min-w-target items-center justify-center gap-2 rounded-md px-4 font-medium no-underline pointer-coarse:min-w-touch",
              "border border-border-control bg-surface text-text transition-colors duration-(--duration-fast) hover:bg-surface-sunken",
            )}
          >
            <span>{backLabel}</span>
            <Icon name="arrow-right" />
          </Link>
        )}
      </div>
    </div>
  );
}

export interface GatedContentProps {
  readonly title: ReactNode;
  readonly description?: ReactNode;
  readonly action?: ReactNode;
  readonly headingLevel?: 3 | 4;
  readonly className?: string;
}

/** Khối Thông tin nội bộ cho khu vực giới hạn quyền (design-system.md §10: SC-04, SC-42, SC-47). */
export function GatedContent({
  title,
  description,
  action,
  headingLevel = 3,
  className,
}: GatedContentProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <div
      className={cx(
        "flex flex-col items-start gap-4 rounded-2xl border border-dashed border-border-control bg-surface-sunken p-6",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-muted shadow-sm"
      >
        <Icon name="lock" className="size-5" />
      </span>
      <div className="flex flex-col gap-1.5">
        <Heading className="text-base text-text">{title}</Heading>
        {hasContent(description) && <p className="text-sm text-muted">{description}</p>}
      </div>
      {hasContent(action) && <div className="pt-1">{action}</div>}
    </div>
  );
}
