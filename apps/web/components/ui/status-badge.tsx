// Huy hiệu trạng thái: nền nhạt + chữ đậm cùng nhóm màu (tương phản ≥ 4,5:1 theo tokens.css),
// biểu tượng riêng cho từng nhóm để không chỉ dựa vào màu (WCAG 1.4.1).
import type { ReactNode } from "react";

import { cx } from "./cx";
import { Icon, type IconName } from "./icons";
import { describeStatus, type StatusTone } from "./status";

const TONE_CLASSES: Record<StatusTone, string> = {
  success: "bg-success-subtle text-success",
  warning: "bg-warning-subtle text-warning",
  danger: "bg-danger-subtle text-danger",
  info: "bg-info-subtle text-info",
  muted: "bg-surface-sunken text-muted",
};

const TONE_ICONS: Record<StatusTone, IconName> = {
  success: "check",
  warning: "alert",
  danger: "x",
  info: "info",
  muted: "dot",
};

export interface StatusBadgeProps {
  /** Mã trạng thái trong CSDL, ví dụ RECRUITING. */
  readonly status: string;
  /** Ghi đè nhãn mặc định khi màn hình cần câu cụ thể hơn. */
  readonly label?: ReactNode;
  readonly className?: string;
}

export function StatusBadge({ status, label, className }: StatusBadgeProps) {
  const definition = describeStatus(status);
  return (
    <span
      data-status={status}
      data-tone={definition.tone}
      className={cx(
        "inline-flex w-fit shrink-0 items-center gap-1 whitespace-nowrap rounded-sm px-2 py-1 text-xs font-medium",
        TONE_CLASSES[definition.tone],
        className,
      )}
    >
      <Icon name={TONE_ICONS[definition.tone]} />
      {label ?? definition.label}
    </span>
  );
}
