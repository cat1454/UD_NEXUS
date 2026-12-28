"use client";
import { useState } from "react";

import { cx } from "@/components/ui/cx";

/** Ảnh đội đạt giải do Ban tổ chức tải lên; ảnh hỏng thì ẩn hẳn, không để khung vỡ. */
export function TeamPhoto({
  teamName,
  photoUrl,
  className,
}: {
  readonly teamName: string;
  readonly photoUrl: string;
  readonly className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === photoUrl) return null;
  return (
    // Ảnh phục vụ qua API cùng gốc, không qua bộ tối ưu ảnh.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photoUrl}
      alt={`Ảnh tập thể ${teamName}`}
      data-team-photo=""
      className={cx("block aspect-3/2 min-w-0 rounded-lg object-cover", className)}
      onError={() => setFailedUrl(photoUrl)}
    />
  );
}
