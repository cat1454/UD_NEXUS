import { fileVersion } from "@/lib/uploads/file-version";

export interface ResultPhotoRow {
  readonly id: string;
  readonly photoKey: string | null;
}

/** Đường dẫn công khai của ảnh đội đạt giải (API-229); đổi ảnh thì `v` đổi theo. */
export function resultPhotoUrl(slug: string, { id, photoKey }: ResultPhotoRow): string | null {
  if (photoKey === null) return null;
  return `/api/v1/competitions/${encodeURIComponent(slug)}/results/${id}/photo?v=${fileVersion(photoKey)}`;
}
