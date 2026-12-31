/** Đường dẫn ảnh bìa công khai của cuộc thi; `null` khi Ban tổ chức chưa tải ảnh. */
export function competitionBannerUrl(
  slug: string,
  bannerFileKey: string | null | undefined,
): string | null {
  return !bannerFileKey?.trim() ? null : `/api/v1/competitions/${encodeURIComponent(slug)}/banner`;
}
