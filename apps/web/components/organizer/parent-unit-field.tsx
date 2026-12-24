"use client";
// Ô chọn đơn vị quản lý trực tiếp (T-433, ADR-44, ADR-55): bắt buộc, tải lại khi đổi loại đơn vị hoặc trường.
import { parentUnitTypeOf } from "@ud-nexus/core/organizer";
import { useEffect, useId, useState, type ReactNode } from "react";

import { Button } from "@/components/ui";
import { listParentUnits, type ParentUnitOption } from "@/lib/organizer/portal-client";
import type { OrganizerUnitType } from "@/lib/organizer/portal-schemas";

import { SelectField } from "./select-field";
import { missingParentText, registrationReviewerText } from "./unit-labels";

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
  /** Cấp trên đang gắn, vẫn chọn được dù không còn trong danh sách (CLB cũ thuộc Đoàn trường). */
  readonly keptParent?: { readonly id: string; readonly name: string } | null;
  /** Lời nhắc khi có đơn vị để chọn, thay cho lời nhắc của biểu mẫu đăng ký. */
  readonly readyHint?: string;
}

interface LoadedOptions {
  readonly key: string;
  readonly options: readonly ParentUnitOption[];
  readonly failed: boolean;
}

interface ParentChoice {
  readonly id: string;
  readonly name: string;
}

function choicesOf(
  options: readonly ParentUnitOption[],
  excludeUnitId: string | undefined,
  keptParent: ParentChoice | null,
): readonly ParentChoice[] {
  const choices = options.filter(({ id }) => id !== excludeUnitId);
  const isKeptListed = keptParent === null || choices.some(({ id }) => id === keptParent.id);
  return isKeptListed ? choices : [keptParent, ...choices];
}

export function ParentUnitField({
  label,
  unitType,
  universityId,
  value,
  onChange,
  error,
  excludeUnitId,
  keptParent = null,
  readyHint,
}: ParentUnitFieldProps) {
  const id = useId();
  const [loaded, setLoaded] = useState<LoadedOptions | null>(null);
  const [attempt, setAttempt] = useState(0);
  const hasParent = parentUnitTypeOf(unitType) !== null;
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
  }, [isReady, key, unitType, universityId, attempt]);

  if (!isReady) return null;
  const current = loaded?.key === key ? loaded : null;
  const isFailed = current?.failed === true;
  const choices = current === null ? [] : choicesOf(current.options, excludeUnitId, keptParent);
  const selected = choices.find((choice) => choice.id === value);

  function hint(): string {
    if (current === null) return "Đang tải danh sách đơn vị quản lý…";
    if (isFailed) return "Chưa tải được danh sách đơn vị quản lý.";
    if (choices.length === 0) return missingParentText(unitType);
    return readyHint ?? registrationReviewerText(selected?.name);
  }

  function retry() {
    setLoaded(null);
    setAttempt((count) => count + 1);
  }

  return (
    <div className="flex flex-col gap-2">
      <SelectField
        id={id}
        label={label}
        required
        value={selected?.id ?? ""}
        onChange={onChange}
        error={error}
        hint={hint()}
      >
        <option value="">Chọn đơn vị quản lý</option>
        {choices.map((choice) => (
          <option key={choice.id} value={choice.id}>
            {choice.name}
          </option>
        ))}
      </SelectField>
      {isFailed && (
        <Button size="sm" variant="secondary" className="self-start" onClick={retry}>
          Tải lại danh sách
        </Button>
      )}
    </div>
  );
}
