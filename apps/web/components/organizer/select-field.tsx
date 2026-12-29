import type { ReactNode } from "react";

import { SelectField as BaseSelectField } from "@/components/ui";

/** Ô chọn có nhãn, lỗi nối bằng aria-describedby (ủy quyền sang SelectField dùng chung). */
export function SelectField({
  id,
  label,
  value,
  onChange,
  error,
  required,
  hint,
  children,
}: {
  readonly id: string;
  readonly label: ReactNode;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly error?: string;
  readonly required?: boolean;
  readonly hint?: string;
  readonly children: ReactNode;
}) {
  return (
    <BaseSelectField
      id={id}
      label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      error={error}
      required={required}
      hint={hint}
    >
      {children}
    </BaseSelectField>
  );
}
