"use client";
// Bộ lọc của Bảng tin ở cột trái từ xl (design-system.md §13); dưới xl dùng hàng lọc ngay trên danh sách.
import { useId, useState } from "react";

import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { cx } from "@/components/ui/cx";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

import { shortFilterList, type FeedSort } from "./feed-model";

export interface FeedFilterCompetition {
  readonly id: string;
  readonly title: string;
  readonly slug?: string;
  readonly bannerUrl?: string | null;
  readonly appearance?: CompetitionAppearance;
}

export interface FeedFilterColumnProps {
  readonly competitions: readonly FeedFilterCompetition[];
  readonly selectedId: string | null;
  readonly sort: FeedSort;
  readonly onSelect: (competitionId: string) => void;
  readonly onSort: (sort: string) => void;
}

const ROW =
  "-mx-2 flex min-h-touch items-center gap-3 rounded-md px-2 py-1 text-left text-sm transition-colors duration-(--duration-fast)";

export function FeedFilterColumn({
  competitions,
  selectedId,
  sort,
  onSelect,
  onSort,
}: FeedFilterColumnProps) {
  const sortId = useId();
  const [isExpanded, setIsExpanded] = useState(false);
  const shortList = shortFilterList(competitions, selectedId);
  const shown = isExpanded ? competitions : shortList;
  const hiddenCount = competitions.length - shortList.length;
  const rowStyle = (isSelected: boolean) =>
    cx(
      ROW,
      isSelected
        ? "bg-primary-subtle font-semibold text-primary-hover"
        : "font-medium text-text hover:bg-surface-sunken",
    );
  return (
    <div className="flex flex-col gap-4 border-b border-border pb-5">
      <h2 className="text-lg font-semibold text-text">Bộ lọc</h2>
      <div role="group" aria-label="Lọc theo cuộc thi" className="flex flex-col gap-1">
        <button
          type="button"
          aria-pressed={selectedId === null}
          onClick={() => onSelect("")}
          className={rowStyle(selectedId === null)}
        >
          Tất cả
        </button>
        {shown.map((competition) => (
          <button
            key={competition.id}
            type="button"
            aria-pressed={selectedId === competition.id}
            title={competition.title}
            onClick={() => onSelect(competition.id)}
            className={rowStyle(selectedId === competition.id)}
          >
            <CompetitionLogo
              id={competition.id}
              title={competition.title}
              slug={competition.slug ?? ""}
              bannerUrl={competition.bannerUrl}
              appearance={competition.appearance}
              size="sm"
            />
            <span className="line-clamp-2 min-w-0">{competition.title}</span>
          </button>
        ))}
        {hiddenCount > 0 && (
          <button
            type="button"
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((value) => !value)}
            className="min-h-touch self-start text-sm font-semibold text-primary hover:underline"
          >
            {isExpanded ? "Thu gọn" : `Xem thêm ${hiddenCount} cuộc thi`}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={sortId} className="text-sm font-semibold text-text">
          Sắp xếp
        </label>
        <select
          id={sortId}
          value={sort}
          onChange={(event) => onSort(event.target.value)}
          className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text"
        >
          <option value="createdAt,desc">Mới đăng trước</option>
          <option value="createdAt,asc">Cũ trước</option>
        </select>
      </div>
    </div>
  );
}
