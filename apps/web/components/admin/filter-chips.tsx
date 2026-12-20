"use client";
// Nhóm chip lọc một lựa chọn: mỗi chip là nút thật có aria-pressed, cả nhóm nằm trong fieldset có
// legend để trình đọc màn hình đọc "Trạng thái hồ sơ, nhóm". Vùng bấm ≥ 44 px trên màn hình cảm ứng.
import { Icon } from "@/components/ui";
import { cx } from "@/components/ui/cx";

export interface FilterChipOption<T extends string> {
  readonly value: T;
  readonly label: string;
}

export interface FilterChipsProps<T extends string> {
  readonly legend: string;
  readonly options: readonly FilterChipOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly className?: string;
}

export function FilterChips<T extends string>({
  legend,
  options,
  value,
  onChange,
  className,
}: FilterChipsProps<T>) {
  return (
    <fieldset className={cx("flex min-w-0 flex-col gap-2", className)}>
      <legend className="mb-2 text-sm font-medium text-text">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <button
              key={option.value || "all"}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                if (!selected) onChange(option.value);
              }}
              className={cx(
                "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm font-medium pointer-coarse:min-h-touch",
                "transition-[background-color,border-color,color,transform] duration-(--duration-fast) motion-safe:active:scale-[0.97]",
                selected
                  ? "border-primary bg-primary-subtle text-primary"
                  : "border-border-control bg-surface text-text hover:border-primary hover:text-primary",
              )}
            >
              {selected && <Icon name="check" />}
              {option.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
