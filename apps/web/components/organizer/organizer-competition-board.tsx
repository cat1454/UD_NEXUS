"use client";
// Tổng quan Ban tổ chức (design-system.md §13): danh sách cuộc thi bên trái, cuộc thi đang chọn bên phải.
// Mỗi hàng vẫn có liên kết Quản trị riêng nên mở trang quản trị không tốn thêm lần bấm; dưới lg chỉ còn
// danh sách, chọn một hàng thì các lối tắt mở ngay dưới hàng đó.
import type { Route } from "next";
import Link from "next/link";
import { useState } from "react";

import { CompetitionLogo } from "@/components/competitions/competition-logo";
import { StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { vnDateParts } from "@/components/ui/vn-date";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

export interface OrganizerBoardItem {
  readonly id: string;
  readonly title: string;
  readonly slug: string;
  readonly bannerUrl: string | null;
  readonly appearance?: CompetitionAppearance;
  readonly status: string;
  readonly unitName: string;
  readonly registrationDeadline: string;
  readonly teamCount: number;
  readonly roundCount: number;
}

const SHORTCUTS = [
  ["teams", "Xác minh sinh viên"],
  ["judges", "Giám khảo và phân công"],
  ["mentoring", "Lịch cố vấn"],
  ["results", "Kết quả"],
  ["stats", "Thống kê"],
  ["organizers", "Thành viên Ban tổ chức"],
] as const;

export function OrganizerCompetitionBoard({
  items,
}: {
  readonly items: readonly OrganizerBoardItem[];
}) {
  const [selectedId, setSelectedId] = useState(items[0]?.id);
  const selected = items.find((item) => item.id === selectedId) ?? items[0];
  if (selected === undefined) return null;
  const due = vnDateParts(selected.registrationDeadline);
  return (
    <div className="overflow-clip rounded-lg border border-border bg-surface lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <ul className="lg:border-r lg:border-border">
        {items.map((item) => {
          const isSelected = item.id === selected.id;
          return (
            <li key={item.id} className="border-b border-border last:border-b-0">
              <div
                className={`flex items-center gap-3 border-l-4 pr-4 ${isSelected ? "border-primary bg-primary-subtle" : "border-transparent hover:bg-surface-sunken"}`}
              >
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => setSelectedId(item.id)}
                  className="flex min-h-touch min-w-0 flex-1 items-center gap-3 py-3 pl-3 text-left focus-visible:-outline-offset-4"
                >
                  <CompetitionLogo
                    id={item.id}
                    title={item.title}
                    slug={item.slug}
                    bannerUrl={item.bannerUrl}
                    appearance={item.appearance}
                    size="sm"
                  />
                  <span className="flex min-w-0 flex-col items-start gap-1.5">
                    <span className="font-semibold break-words text-text">{item.title}</span>
                    <StatusBadge status={item.status} />
                  </span>
                </button>
                <Link
                  prefetch={false}
                  href={`/organizer/competitions/${item.id}` as Route}
                  aria-label={`Quản trị ${item.title}`}
                  className={actionStyles("secondary", "sm")}
                >
                  Quản trị
                </Link>
              </div>
              {isSelected && (
                <div className="border-t border-border p-4 lg:hidden">
                  <CompetitionShortcuts item={item} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <section
        aria-labelledby="organizer-selected-heading"
        className="hidden flex-col gap-7 p-8 lg:sticky lg:top-16 lg:flex lg:self-start"
      >
        <div className="flex items-center gap-5">
          <CompetitionLogo
            id={selected.id}
            title={selected.title}
            slug={selected.slug}
            bannerUrl={selected.bannerUrl}
            appearance={selected.appearance}
            size="lg"
          />
          <div className="flex min-w-0 flex-col gap-2">
            <h3 id="organizer-selected-heading" className="text-2xl font-semibold text-balance">
              {selected.title}
            </h3>
            <p className="text-muted">{selected.unitName}</p>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr_1fr] gap-x-8 border-y border-border py-5">
          <Fact label="Hạn đăng ký" value={due === null ? "" : `${due.day}/${due.month}`} />
          <Fact label="Đội đăng ký" value={selected.teamCount} />
          <Fact label="Vòng thi" value={selected.roundCount} />
        </dl>
        <CompetitionShortcuts item={selected} />
      </section>
    </div>
  );
}

function Fact({ label, value }: { readonly label: string; readonly value: number | string }) {
  return (
    <div>
      <dt className="mb-2 text-sm text-muted">{label}</dt>
      <dd className="ui-num text-4xl leading-none font-semibold">{value}</dd>
    </div>
  );
}

function CompetitionShortcuts({ item }: { readonly item: OrganizerBoardItem }) {
  return (
    <ul className="grid gap-x-6 sm:grid-cols-2">
      {SHORTCUTS.map(([segment, label]) => (
        <li key={segment}>
          <Link
            prefetch={false}
            href={`/organizer/competitions/${item.id}/${segment}` as Route}
            aria-label={`${label}: ${item.title}`}
            className="flex min-h-touch items-center font-medium text-primary underline-offset-4 hover:text-primary-hover hover:underline"
          >
            {label}
          </Link>
        </li>
      ))}
    </ul>
  );
}
