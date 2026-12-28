"use client";
// Ô nhận diện của từng cuộc thi (design-system.md §13): logo Ban tổ chức tải lên, rồi tới ảnh bìa; chưa có
// ảnh thì ô màu trơn với chữ viết tắt. Tên cuộc thi luôn đi kèm nên ô này ẩn với trình đọc màn hình.
import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { competitionInitials, competitionSurface } from "@/lib/competition-color";
import type { CompetitionAppearance } from "@/lib/competitions/appearance";

import { resolveCompetitionBannerUrl } from "./detail-view-models";

const SIZES = {
  sm: "size-11 rounded-md text-sm",
  md: "size-20 rounded-lg text-2xl",
  lg: "size-22 rounded-lg text-2xl md:size-30 md:text-4xl",
  xl: "size-28 rounded-lg text-3xl md:size-40 md:text-5xl",
} as const;

export interface CompetitionLogoProps {
  readonly id: string;
  readonly title: string;
  readonly slug?: string;
  readonly bannerUrl?: string | null | undefined;
  readonly appearance?: CompetitionAppearance | null | undefined;
  readonly size?: keyof typeof SIZES;
  readonly className?: string;
}

export function CompetitionLogo({
  id,
  title,
  slug = "",
  bannerUrl,
  appearance,
  size = "md",
  className,
}: CompetitionLogoProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const logoUrl = appearance?.logoUrl ?? null;
  const image = [logoUrl, resolveCompetitionBannerUrl({ slug, bannerUrl: bannerUrl ?? null })].find(
    (url) => url !== null && url !== failedUrl,
  );
  const isLogo = Boolean(image) && image === logoUrl;
  return (
    <span
      aria-hidden="true"
      data-competition-logo={!image ? "initials" : isLogo ? "logo" : "banner"}
      className={cx(
        "flex shrink-0 items-center justify-center overflow-hidden font-bold",
        isLogo && "border border-border bg-white",
        SIZES[size],
        className,
      )}
      style={isLogo ? undefined : competitionSurface(id, appearance?.themeColor)}
    >
      {!image ? (
        competitionInitials(title)
      ) : (
        // Ảnh phục vụ qua API cùng gốc, không qua bộ tối ưu ảnh.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={image}
          alt=""
          loading="lazy"
          className={cx("size-full", isLogo ? "object-contain p-[6%]" : "object-cover")}
          onError={() => setFailedUrl(image)}
        />
      )}
    </span>
  );
}
