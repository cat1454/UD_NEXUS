import type { ReactNode } from "react";

import styles from "./guest-frame.module.css";

/**
 * Một khung của trang chủ khách: trên máy tính cao đúng một màn hình (trừ thanh trên), nội dung căn
 * giữa theo chiều dọc. Nội dung dài hơn thì khung tự cao thêm, không cắt.
 */
export function GuestFrame({
  tinted = false,
  children,
}: {
  readonly tinted?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div data-guest-frame="" data-tinted={tinted} className={styles.frame}>
      {children}
    </div>
  );
}
