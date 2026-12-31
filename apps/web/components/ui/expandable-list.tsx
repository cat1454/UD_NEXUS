"use client";
// Danh sách dài hiện vài mục đầu, phần còn lại mở bằng "Xem thêm" và đóng lại bằng "Thu gọn".
import { useState, type ReactNode } from "react";

export interface ExpandableListProps<T> {
  readonly items: readonly T[];
  /** Số mục hiện sẵn. */
  readonly limit: number;
  /** Danh từ của mục, ví dụ "đồ án": nút ghi "Xem thêm 3 đồ án". */
  readonly noun: string;
  readonly className?: string;
  readonly children: (item: T) => ReactNode;
}

export function ExpandableList<T>({
  items,
  limit,
  noun,
  className,
  children,
}: ExpandableListProps<T>) {
  const [isExpanded, setIsExpanded] = useState(false);
  const hiddenCount = Math.max(0, items.length - limit);
  const shown = isExpanded ? items : items.slice(0, limit);
  return (
    <div className="flex min-w-0 flex-col items-start gap-2">
      <ul className={className}>{shown.map(children)}</ul>
      {hiddenCount > 0 && (
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((value) => !value)}
          className="min-h-touch text-sm font-semibold text-primary underline-offset-4 hover:underline"
        >
          {isExpanded ? "Thu gọn" : `Xem thêm ${hiddenCount} ${noun}`}
        </button>
      )}
    </div>
  );
}
