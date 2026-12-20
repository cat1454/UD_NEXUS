"use client";

import { Button } from "@/components/ui";
import type { PaginationMeta } from "@/lib/portal/api-client";

export interface PaginationControlsProps {
  readonly meta: PaginationMeta;
  readonly ariaLabel: string;
  readonly itemLabel: string;
  readonly loading?: boolean;
  readonly onPageChange: (nextPage: number) => void;
}

export function PaginationControls({
  meta,
  ariaLabel,
  itemLabel,
  loading = false,
  onPageChange,
}: PaginationControlsProps) {
  if (meta.totalPages <= 1) {
    return null;
  }

  return (
    <nav
      aria-label={ariaLabel}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
    >
      <p className="text-sm text-muted">
        Trang <span className="font-medium text-text tabular-nums">{meta.page}</span> /{" "}
        <span className="font-medium text-text tabular-nums">{meta.totalPages}</span> ({meta.total}{" "}
        {itemLabel})
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabledReason={meta.page <= 1 ? "Đang ở trang đầu" : loading ? "Đang tải" : undefined}
          onClick={() => onPageChange(meta.page - 1)}
        >
          Trang trước
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabledReason={
            meta.page >= meta.totalPages ? "Đang ở trang cuối" : loading ? "Đang tải" : undefined
          }
          onClick={() => onPageChange(meta.page + 1)}
        >
          Trang sau
        </Button>
      </div>
    </nav>
  );
}
