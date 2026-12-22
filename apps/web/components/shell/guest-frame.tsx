import type { ReactNode } from "react";

import styles from "./guest-frame.module.css";

/**
 * Một khung của trang chủ khách: trên máy tính cao đúng một màn hình (trừ thanh trên), nội dung căn
 * giữa theo chiều dọc. Nội dung dài hơn thì khung tự cao thêm, không cắt.
 */
export function GuestFrame({
  tone,
  children,
}: {
  /** Nền tràn hết chiều ngang: `surface` là trắng, `hero` là xanh nhạt. Bỏ trống thì theo nền trang. */
  readonly tone?: "surface" | "hero";
  readonly children: ReactNode;
}) {
  return (
    <div data-guest-frame="" data-tone={tone} className={styles.frame}>
      {children}
    </div>
  );
}
