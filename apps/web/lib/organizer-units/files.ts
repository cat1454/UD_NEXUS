// Tệp của đơn vị tổ chức (A01): logo công khai và minh chứng chỉ người duyệt, thành viên đơn vị mở được.
import { z } from "zod";

import { fileVersion } from "@/lib/uploads/file-version";

export const unitEvidenceFileSchema = z.object({ name: z.string(), url: z.string() });
export type UnitEvidenceFile = z.infer<typeof unitEvidenceFileSchema>;

interface UnitFilesRow {
  readonly id: string;
  readonly evidenceFileKey: string | null;
  readonly evidenceFileName: string | null;
  readonly logoFileKey: string | null;
}

/** Đường dẫn đổi theo từng ảnh nên trình duyệt được phép nhớ lâu. */
export function unitLogoUrl(unit: Pick<UnitFilesRow, "id" | "logoFileKey">): string | null {
  if (unit.logoFileKey === null) return null;
  return `/api/v1/organizer-units/${unit.id}/logo?v=${fileVersion(unit.logoFileKey)}`;
}

/** Thay khóa tệp nội bộ bằng đường dẫn mở được trước khi trả cho trình duyệt. */
export function withUnitFiles<T extends UnitFilesRow>(unit: T) {
  const { evidenceFileKey, evidenceFileName, logoFileKey, ...rest } = unit;
  const evidenceFile: UnitEvidenceFile | null =
    evidenceFileKey === null || evidenceFileName === null
      ? null
      : { name: evidenceFileName, url: `/api/v1/organizer/units/${unit.id}/evidence` };
  return { ...rest, evidenceFile, logoUrl: unitLogoUrl({ id: unit.id, logoFileKey }) };
}

export const UNIT_FILES_SELECT = {
  evidenceFileKey: true,
  evidenceFileName: true,
  logoFileKey: true,
} as const;
