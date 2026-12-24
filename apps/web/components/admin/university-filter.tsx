"use client";
import { useId } from "react";

import { formatUniversityOption } from "@/components/organizer/unit-labels";

export interface UniversitySummary {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly isActive?: boolean;
}

/** Ô lọc theo trường của các danh sách trên trang Thẩm định. */
export function UniversityFilter({
  universities,
  value,
  onChange,
}: {
  readonly universities: readonly UniversitySummary[];
  readonly value: string;
  readonly onChange: (universityId: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1 lg:min-w-72">
      <label htmlFor={id} className="font-medium text-text">
        Trường
      </label>
      <select
        id={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-touch w-full min-w-0 rounded-md border border-border-control bg-surface px-3 text-base text-text transition-colors duration-(--duration-fast) hover:border-primary"
      >
        <option value="">Tất cả trường</option>
        {universities.map((university) => (
          <option key={university.id} value={university.id}>
            {formatUniversityOption(university)}
          </option>
        ))}
      </select>
    </div>
  );
}
