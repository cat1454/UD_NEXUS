"use client";
// Thanh không gian của đơn vị (T-433): luôn nói rõ đang ở đơn vị nào, với vai trò gì, và đổi sang đơn vị khác
// của mình mà không phải quay lại danh sách.
import { isManagingUnitType } from "@ud-nexus/core/organizer";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useId } from "react";

import { cx } from "@/components/ui/cx";

import { SelectField } from "./select-field";
import { memberRoleText, unitTypeText } from "./unit-labels";

export interface UnitSpace {
  readonly id: string;
  readonly name: string;
  readonly unitType: string;
  readonly role: string;
}

const canReviewChildren = (space: UnitSpace) =>
  space.role === "LEAD" && isManagingUnitType(space.unitType);

export function UnitSpaceBar({
  current,
  spaces,
}: {
  readonly current: UnitSpace;
  readonly spaces: readonly UnitSpace[];
}) {
  const selectId = useId();
  const pathname = usePathname();
  const router = useRouter();
  const membersHref = (id: string) => `/organizer/units/${id}/members` as const;
  const childrenHref = (id: string) => `/organizer/units/${id}/child-units` as const;
  const isChildrenPage = pathname === childrenHref(current.id);

  const switchTo = (id: string) => {
    const next = spaces.find((space) => space.id === id);
    if (next === undefined) return;
    router.push(isChildrenPage && canReviewChildren(next) ? childrenHref(id) : membersHref(id));
  };
  const tabs = [
    { href: membersHref(current.id), label: "Thành viên", isCurrent: !isChildrenPage },
    ...(canReviewChildren(current)
      ? [{ href: childrenHref(current.id), label: "Đơn vị trực thuộc", isCurrent: isChildrenPage }]
      : []),
  ];

  return (
    <div className="mx-auto mb-6 flex w-full max-w-4xl flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0 self-center">
          <p className="font-semibold break-words text-text">{current.name}</p>
          <p className="text-sm text-muted">
            {unitTypeText(current.unitType)} · Bạn là {memberRoleText(current.role)}
          </p>
        </div>
        {spaces.length > 1 && (
          <div className="w-full sm:w-72">
            <SelectField id={selectId} label="Chuyển đơn vị" value={current.id} onChange={switchTo}>
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name} ({memberRoleText(space.role)})
                </option>
              ))}
            </SelectField>
          </div>
        )}
      </div>
      <nav
        aria-label="Trang của đơn vị"
        className="flex flex-wrap gap-2 border-t border-border pt-3"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.isCurrent ? "page" : undefined}
            className={cx(
              "inline-flex min-h-touch items-center rounded-md px-3 text-text",
              tab.isCurrent ? "bg-surface-sunken font-semibold" : "hover:bg-surface-sunken",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
