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
  /** Không cho chọn chính đơn vị đang gắn. */
  readonly excludeUnitId?: string;
  /** Lời nhắc thay cho lời nhắc của biểu mẫu đăng ký. */
  readonly hints?: ParentUnitHints;
}

interface ParentUnitHints {
  readonly failed: string;
  readonly empty: string;
  readonly ready: string;
}

const REGISTRATION_HINTS: ParentUnitHints = {
  failed:
    "Chưa tải được danh sách. Bạn vẫn gửi được hồ sơ, Quản trị viên Đại học Đà Nẵng sẽ duyệt.",
  empty:
    "Trường này chưa có đơn vị quản lý nào được duyệt. Quản trị viên Đại học Đà Nẵng sẽ duyệt hồ sơ.",
  ready: "Đơn vị bạn chọn sẽ duyệt hồ sơ. Để trống thì Quản trị viên Đại học Đà Nẵng duyệt.",
};

interface LoadedOptions {
  readonly key: string;
  readonly options: readonly ParentUnitOption[];
  readonly failed: boolean;
}

function hintFor(
  isFailed: boolean,
  options: readonly ParentUnitOption[] | undefined,
  hints: ParentUnitHints,
): string {
  if (isFailed) return hints.failed;
  if (options === undefined) return "Đang tải danh sách đơn vị quản lý…";
  return options.length === 0 ? hints.empty : hints.ready;
}

export function ParentUnitField({
  label,
  unitType,
  universityId,
  value,
  onChange,
  error,
  excludeUnitId,
  hints = REGISTRATION_HINTS,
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
  const options = current?.options.filter((option) => option.id !== excludeUnitId);
  return (
    <SelectField
      id={id}
      label={label}
      value={current === null ? "" : value}
      onChange={onChange}
      error={error}
      hint={hintFor(current?.failed === true, options, hints)}
    >
      <option value="">Chưa chọn</option>
      {options?.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </SelectField>
  );
}
