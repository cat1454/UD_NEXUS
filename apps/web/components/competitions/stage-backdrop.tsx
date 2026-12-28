import { cx } from "@/components/ui/cx";
import { stageBackdropImage } from "@/lib/competition-color";

/**
 * Ảnh nền Ban tổ chức tự thiết kế, phủ lớp tối để chữ luôn đọc được. Ảnh lỗi thì lộ nền theo màu cuộc thi.
 * Khối cha cần `relative isolate`; bản tràn viền dựa vào `overflow-x-clip` của khung trang.
 */
export function StageBackdrop({
  id,
  themeColor,
  url,
  isFullBleed = false,
}: {
  readonly id: string;
  readonly themeColor?: string | null | undefined;
  readonly url: string | null | undefined;
  readonly isFullBleed?: boolean;
}) {
  if (!url) return null;
  return (
    <div
      aria-hidden="true"
      data-stage-backdrop=""
      className={cx(
        "absolute inset-y-0 -z-10 bg-cover bg-center",
        isFullBleed ? "left-1/2 w-screen -translate-x-1/2" : "inset-x-0",
      )}
      style={{ backgroundImage: stageBackdropImage(id, themeColor, url) }}
    />
  );
}
