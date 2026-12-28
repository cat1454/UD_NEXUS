"use client";
// Chủ trì tải, thay hoặc gỡ logo ngay trên thẻ đơn vị (SC-21).
import { deleteUnitLogo, uploadUnitLogo } from "@/lib/organizer/portal-client";

import { ImageUploadButtons } from "./image-upload-buttons";

export function UnitLogoEditor({
  unitId,
  unitName,
  hasLogo,
  onChange,
}: {
  readonly unitId: string;
  readonly unitName: string;
  readonly hasLogo: boolean;
  readonly onChange: (logoUrl: string | null) => void;
}) {
  return (
    <ImageUploadButtons
      noun="logo"
      ownerName={unitName}
      hasImage={hasLogo}
      hint="PNG, JPEG hoặc WebP, tối đa 5 MB."
      onUpload={async (file) => onChange((await uploadUnitLogo(unitId, file)).logoUrl)}
      onRemove={async () => {
        await deleteUnitLogo(unitId);
        onChange(null);
      }}
    />
  );
}
