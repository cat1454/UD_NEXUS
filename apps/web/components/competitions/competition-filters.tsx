"use client";
// Cột lọc bên trái của Cổng cuộc thi (design-system.md §13): bấm là lọc, bộ lọc nằm trên URL.
import { useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icons";
import type { CompetitionFacets } from "@/lib/competitions/portal-facets";

import { OrganizerLogo } from "./organizer-logo";
import {
  COMPETITION_GROUP_OPTIONS,
  COMPETITION_PHASE_OPTIONS,
  COMPETITION_SORT_OPTIONS,
  COMPETITION_STATUS_OPTIONS,
  QUICK_FILTERS,
  changePhase,
  hasActiveFilters,
  parseGroupBy,
  statusOptionsForPhase,
  type CompetitionPortalFilters,
} from "./portal-model";

/** Danh sách dài hơn mức này thì thu gọn, mục đang chọn luôn hiện. */
const VISIBLE_OPTIONS = 6;

/**
 * Hết hạn trong 7 ngày và Sắp có phiên ghép đội chỉ có nghĩa khi cuộc thi còn nhận đăng ký, nên chọn
 * trạng thái muộn hơn thì bỏ hai điều kiện đó thay vì ra danh sách rỗng.
 */
export function statusPatch(
  status: CompetitionPortalFilters["status"],
): Partial<CompetitionPortalFilters> {
  return status === "" || status === "PUBLISHED"
    ? { status }
    : { status, closingSoon: false, hasDropSession: false };
}

export interface CompetitionFiltersProps {
  readonly filters: CompetitionPortalFilters;
  readonly facets: CompetitionFacets;
  readonly onChange: (next: CompetitionPortalFilters) => void;
  readonly onReset: () => void;
}

interface Option {
  readonly key: string;
  readonly label: string;
  readonly isSelected: boolean;
  readonly onSelect: () => void;
  readonly count?: number;
  readonly logo?: ReactNode;
}

export function CompetitionFilters({
  filters,
  facets,
  onChange,
  onReset,
}: CompetitionFiltersProps) {
  const sortId = useId();
  const groupId = useId();
  const apply = (patch: Partial<CompetitionPortalFilters>) =>
    onChange({ ...filters, ...patch, page: 1 });
  const quickOptions = QUICK_FILTERS.filter(({ key }) => filters[key] || facets[key] > 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex min-h-target items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-text">Bộ lọc</h2>
        {hasActiveFilters(filters) && (
          <Button variant="text" size="sm" onClick={onReset}>
            Xóa bộ lọc
          </Button>
        )}
      </div>

      <ActiveFilters filters={filters} facets={facets} apply={apply} />

      <div
        role="group"
        aria-label="Giai đoạn cuộc thi"
        className="grid grid-cols-2 rounded-lg bg-surface-sunken p-1"
      >
        {COMPETITION_PHASE_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filters.phase === option.value}
            onClick={() => onChange(changePhase(filters, option.value))}
            className={cx(
              "min-h-touch rounded-md px-2 text-sm font-semibold transition-colors duration-(--duration-fast)",
              filters.phase === option.value
                ? "bg-primary text-white"
                : "text-muted hover:text-text",
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {filters.phase === "ONGOING" && quickOptions.length > 0 && (
        <OptionGroup
          title="Chọn nhanh"
          options={quickOptions.map(({ key, label }) => ({
            key,
            label,
            count: facets[key],
            isSelected: filters[key],
            onSelect: () => apply({ [key]: !filters[key] }),
          }))}
        />
      )}

      <OptionGroup
        title="Trạng thái"
        label="Lọc theo trạng thái cuộc thi"
        options={[
          {
            key: "",
            label: "Tất cả trạng thái",
            isSelected: filters.status === "",
            onSelect: () => apply({ status: "" }),
          },
          ...statusOptionsForPhase(filters.phase).map((option) => ({
            key: option.value,
            label: option.label,
            isSelected: filters.status === option.value,
            onSelect: () => apply(statusPatch(option.value)),
          })),
        ]}
      />

      <OptionGroup
        title="Đơn vị tổ chức"
        options={facets.units.map((unit) => ({
          key: unit.id,
          label: unit.name,
          count: unit.count,
          logo: (
            <OrganizerLogo logoUrl={unit.logoUrl} universityCode={unit.universityCode} size="md" />
          ),
          isSelected: filters.organizerUnitId === unit.id,
          onSelect: () =>
            apply({ organizerUnitId: filters.organizerUnitId === unit.id ? "" : unit.id }),
        }))}
      />

      {facets.fields.length > 0 && (
        <OptionGroup
          title="Lĩnh vực"
          options={facets.fields.map(({ value, count }) => {
            const isSelected = filters.field.toLowerCase() === value.toLowerCase();
            return {
              key: value,
              label: value,
              count,
              isSelected,
              onSelect: () => apply({ field: isSelected ? "" : value }),
            };
          })}
        />
      )}

      <div className="flex flex-col gap-4 border-t border-border pt-5">
        <FilterSelect
          id={sortId}
          label="Sắp xếp"
          value={filters.sort}
          onChange={(sort) => apply({ sort })}
        >
          {COMPETITION_SORT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect
          id={groupId}
          label="Nhóm theo"
          value={filters.groupBy}
          onChange={(groupBy) => apply({ groupBy: parseGroupBy(groupBy) })}
        >
          <option value="">Không nhóm</option>
          {COMPETITION_GROUP_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </FilterSelect>
      </div>
    </div>
  );
}

/** Các điều kiện đang áp dụng, bấm để gỡ từng mục. */
function ActiveFilters({
  filters,
  facets,
  apply,
}: Pick<CompetitionFiltersProps, "filters" | "facets"> & {
  readonly apply: (patch: Partial<CompetitionPortalFilters>) => void;
}) {
  const status = COMPETITION_STATUS_OPTIONS.find((option) => option.value === filters.status);
  const unit = facets.units.find((option) => option.id === filters.organizerUnitId);
  const chips: { label: string; patch: Partial<CompetitionPortalFilters> }[] = [
    ...(filters.keyword === "" ? [] : [{ label: `“${filters.keyword}”`, patch: { keyword: "" } }]),
    ...QUICK_FILTERS.filter(({ key }) => filters[key]).map(({ key, label }) => ({
      label,
      patch: { [key]: false },
    })),
    ...(status === undefined ? [] : [{ label: status.label, patch: { status: "" as const } }]),
    ...(filters.organizerUnitId === ""
      ? []
      : [{ label: unit?.name ?? "Đơn vị đang chọn", patch: { organizerUnitId: "" } }]),
    ...(filters.field === "" ? [] : [{ label: filters.field, patch: { field: "" } }]),
  ];
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Điều kiện đang lọc" className="flex flex-wrap gap-2">
      {chips.map((chip) => (
        <li key={chip.label} className="max-w-full">
          <button
            type="button"
            onClick={() => apply(chip.patch)}
            className="inline-flex min-h-target max-w-full items-center gap-1.5 rounded-full bg-primary px-3 py-1 text-left text-sm font-medium text-white hover:bg-primary-hover pointer-coarse:min-h-touch"
          >
            <span className="sr-only">Bỏ điều kiện </span>
            <span className="min-w-0 truncate">{chip.label}</span>
            <Icon name="x" className="size-3.5 shrink-0" />
          </button>
        </li>
      ))}
    </ul>
  );
}

function OptionGroup({
  title,
  label,
  options,
}: {
  readonly title: string;
  readonly label?: string;
  readonly options: readonly Option[];
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const shown = isExpanded
    ? options
    : options.filter((option, index) => index < VISIBLE_OPTIONS || option.isSelected);
  const canExpand = options.length > VISIBLE_OPTIONS;
  return (
    <div role="group" aria-label={label ?? title} className="flex min-w-0 flex-col gap-1">
      <p aria-hidden="true" className="pb-1 text-sm font-semibold text-text">
        {title}
      </p>
      {options.length === 0 && <p className="text-sm text-muted">Chưa có lựa chọn.</p>}
      {shown.map((option) => (
        <OptionButton key={option.key} option={option} />
      ))}
      {canExpand && (
        <Button
          variant="text"
          size="sm"
          className="self-start"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((prev) => !prev)}
        >
          {isExpanded ? "Thu gọn" : `Xem thêm ${options.length - VISIBLE_OPTIONS}`}
        </Button>
      )}
    </div>
  );
}

function OptionButton({ option }: { readonly option: Option }) {
  const { label, count, logo, isSelected } = option;
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={option.onSelect}
      className={cx(
        "-mx-2 flex min-h-9 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors duration-(--duration-fast) pointer-coarse:min-h-touch",
        isSelected
          ? "bg-primary-subtle font-semibold text-primary-hover"
          : "text-text hover:bg-surface-sunken",
      )}
    >
      {logo}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{label}</span>
      {isSelected && <Icon name="check" className="size-4 shrink-0" />}
      {count !== undefined && (
        <span className="shrink-0 text-muted tabular-nums">
          {count}
          <span className="sr-only"> cuộc thi</span>
        </span>
      )}
    </button>
  );
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  children,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold text-text">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-touch w-full rounded-md border border-border-control bg-surface px-3 text-base text-text focus:border-primary"
      >
        {children}
      </select>
    </div>
  );
}
