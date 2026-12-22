"use client";
import type { ReactNode } from "react";

import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

/** Bảng đang tải lại: giữ dữ liệu cũ, làm mờ và báo "Đang cập nhật" để người dùng biết bộ lọc đã ăn. */
export function RefreshingRegion({
  refreshing,
  label,
  children,
}: {
  readonly refreshing: boolean;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="relative flex flex-col gap-3" aria-busy={refreshing || undefined}>
      {refreshing && (
        <p role="status" className="flex items-center gap-2 text-sm text-muted">
          <Icon name="spinner" />
          {label}
        </p>
      )}
      <div
        className={cx(
          "transition-opacity duration-(--duration-fast)",
          refreshing && "pointer-events-none opacity-55",
        )}
      >
        {children}
      </div>
    </div>
  );
}
