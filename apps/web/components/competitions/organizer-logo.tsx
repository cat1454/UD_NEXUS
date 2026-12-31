"use client";
// Logo của đơn vị tổ chức: ảnh đơn vị tự tải lên, chưa có thì dùng logo trường. Tên đơn vị luôn đi kèm nên
// ảnh chỉ để nhìn.
import Image from "next/image";
import { useState } from "react";

import { cx } from "@/components/ui/cx";
import { schoolVisual } from "@/lib/schools";

const SIZES = { sm: 20, md: 24, hero: 36, lg: 56 } as const;

export function OrganizerLogo({
  logoUrl,
  universityCode,
  size = "sm",
}: {
  readonly logoUrl?: string | null | undefined;
  readonly universityCode: string;
  readonly size?: keyof typeof SIZES;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const pixels = SIZES[size];
  const hasOwnLogo = Boolean(logoUrl) && logoUrl !== failedUrl;
  const src = hasOwnLogo ? logoUrl : schoolVisual(universityCode).logoSrc;
  if (!src) return null;
  return (
    <Image
      src={src}
      alt=""
      width={pixels}
      height={pixels}
      // Logo đơn vị phục vụ qua API cùng gốc, không qua bộ tối ưu ảnh.
      unoptimized={hasOwnLogo}
      data-organizer-logo={hasOwnLogo ? "unit" : "school"}
      style={{ width: pixels, height: pixels }}
      className={cx(
        "shrink-0 bg-white object-contain",
        size === "lg"
          ? "rounded-md border border-border p-1"
          : hasOwnLogo
            ? "rounded-sm"
            : "rounded-full",
      )}
      onError={() => setFailedUrl(src)}
    />
  );
}
