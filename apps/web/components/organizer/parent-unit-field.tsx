"use client";
// Ô chọn đơn vị quản lý trực tiếp (T-433, ADR-44): tải lại khi đổi loại đơn vị hoặc trường. Không bắt buộc,
// bỏ trống thì Quản trị ĐHĐN duyệt hồ sơ.
import { isManagingUnitType } from "@ud-nexus/core/organizer";
import { useEffect, useId, useState, type ReactNode } from "react";

import { listParentUnits, type ParentUnitOption } from "@/lib/organizer/portal-client";
import type { OrganizerUnitType } from "@/lib/organizer/portal-schemas";

import { SelectField } from "./select-field";

interface ParentUnitFieldProps {
  readonly label: ReactNode;
  readonly unitType: OrganizerUnitType;
  /** `undefined`: chưa chọn trường. `null`: đơn vị cấp Đại học Đà Nẵng. */
  readonly universityId: string | null | undefined;
  readonly value: string;
  readonly onChange: (parentUnitId: string) => void;
  readonly error?: string;
}

interface LoadedOptions {
  readonly key: string;
  readonly options: readonly ParentUnitOption[];
  readonly failed: boolean;
}

function hintFor(loaded: LoadedOptions | null): string {
  if (loaded === null) return "Đang tải danh sách đơn vị quản lý…";
  if (loaded.failed)
    return "Chưa tải được danh sách. Bạn vẫn gửi được hồ sơ, Quản trị Đại học Đà Nẵng sẽ duyệt.";
  if (loaded.options.length === 0)
    return "Trường này chưa có đơn vị quản lý nào được duyệt. Quản trị Đại học Đà Nẵng sẽ duyệt hồ sơ.";
  return "Đơn vị bạn chọn sẽ duyệt hồ sơ. Để trống thì Quản trị Đại học Đà Nẵng duyệt.";
}

export function ParentUnitField({
  label,
  unitType,
  universityId,
  value,
  onChange,
  error,
}: ParentUnitFieldProps) {
  const id = useId();
  const [loaded, setLoaded] = useState<LoadedOptions | null>(null);
  const hasParent = unitType === "CLUB" || isManagingUnitType(unitType);
  const isReady = hasParent && universityId !== undefined;
  const key = `${unitType}:${universityId ?? "UDN"}`;

  useEffect(() => {
    if (!isReady) return;
    let isActive = true;
    listParentUnits(unitType, universityId).then(
      (options) => isActive && setLoaded({ key, options, failed: false }),
      () => isActive && setLoaded({ key, options: [], failed: true }),
    );
    return () => {
      isActive = false;
    };
  }, [isReady, key, unitType, universityId]);

  if (!isReady) return null;
  const current = loaded?.key === key ? loaded : null;
  return (
    <SelectField
      id={id}
      label={label}
      value={current === null ? "" : value}
      onChange={onChange}
      error={error}
      hint={hintFor(current)}
    >
      <option value="">Chưa chọn</option>
      {current?.options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </SelectField>
  );
}
