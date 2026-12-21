import { cx } from "./cx";

const variants = {
  primary: "bg-primary text-white shadow-sm hover:bg-primary-hover",
  cta: "bg-cta text-white shadow-md hover:bg-cta-hover",
  secondary:
    "border border-border-control bg-surface text-text shadow-sm hover:border-primary hover:bg-primary-subtle hover:text-primary-hover",
  danger: "bg-danger text-white shadow-sm hover:brightness-90",
  // Viền đỏ (design-system.md §11): nút mở hộp thoại của thao tác nguy hiểm, hoặc thao tác làm lại
  // được như Rời kênh, Chặn bí danh. Nền đỏ chỉ dành cho nút xác nhận cuối trong hộp thoại.
  "danger-outline": "border border-danger bg-surface text-danger shadow-sm hover:bg-danger-subtle",
  text: "text-primary underline-offset-4 hover:text-primary-hover hover:underline",
};

/** Một kiểu khóa chung cho mọi biến thể: nền xám nhạt, chữ xám đậm, không bóng, không đổi khi rê chuột. */
export const disabledStyles =
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-surface-sunken disabled:text-muted disabled:shadow-none disabled:hover:border-transparent disabled:hover:bg-surface-sunken disabled:hover:text-muted";

export type ButtonVariant = keyof typeof variants;
export type ButtonSize = "md" | "sm";

// Dùng cùng kiểu cho nút thao tác và liên kết điều hướng.
export function actionStyles(variant: ButtonVariant, size: ButtonSize = "md") {
  return cx(
    "inline-flex min-w-target items-center justify-center gap-2 font-semibold pointer-coarse:min-w-touch",
    "transition-[background-color,color,border-color,transform] duration-(--duration-fast) motion-safe:active:not-aria-disabled:scale-[0.98]",
    size === "md"
      ? "min-h-touch rounded-md px-5 py-2 text-base"
      : "min-h-8 rounded-md px-3 py-1 text-sm pointer-coarse:min-h-touch",
    variants[variant],
  );
}
