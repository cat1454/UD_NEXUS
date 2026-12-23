"use client";

import type { PageMeta } from "@ud-nexus/core";
import { useId } from "react";

import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";

import { PAGE_SIZE_OPTIONS } from "./portal-model";

export interface CompetitionPaginationProps {
  readonly label: string;
  readonly meta: PageMeta;
  readonly onPageChange: (page: number) => void;
  /** Bỏ trống thì không hiện ô chọn số cuộc thi mỗi trang. */
  readonly onPageSizeChange?: (size: number) => void;
}

export function CompetitionPagination({
  label,
  meta,
  onPageChange,
  onPageSizeChange,
}: CompetitionPaginationProps) {
  const pageSizeSelectId = useId();
  return (
    <nav
      aria-label={label}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4"
    >
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
        <span>
          Trang <strong className="text-text">{meta.page}</strong> /{" "}
          <strong className="text-text">{Math.max(1, meta.totalPages)}</strong> · Tổng {meta.total}{" "}
          cuộc thi
        </span>
        {onPageSizeChange !== undefined && (
          <div className="flex items-center gap-2">
            <label htmlFor={pageSizeSelectId} className="text-sm text-muted">
              Mỗi trang
            </label>
            <select
              id={pageSizeSelectId}
              value={meta.size}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className="min-h-target rounded-md border border-border-control bg-surface px-2 text-base text-text focus:border-primary"
            >
              {PAGE_SIZE_OPTIONS.map((sizeOpt) => (
                <option key={sizeOpt} value={sizeOpt}>
                  {sizeOpt}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={meta.page <= 1}
          aria-disabled={meta.page <= 1 || undefined}
          onClick={() => onPageChange(meta.page - 1)}
          className={cx(
            actionStyles("secondary", "sm"),
            "disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          Trang trước
        </button>
        <button
          type="button"
          disabled={meta.totalPages === 0 || meta.page >= meta.totalPages}
          aria-disabled={meta.totalPages === 0 || meta.page >= meta.totalPages || undefined}
          onClick={() => onPageChange(meta.page + 1)}
          className={cx(
            actionStyles("secondary", "sm"),
            "disabled:cursor-not-allowed disabled:opacity-50",
          )}
        >
          Trang sau
        </button>
      </div>
    </nav>
  );
}
