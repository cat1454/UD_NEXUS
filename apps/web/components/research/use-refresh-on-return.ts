"use client";
// Số suất hướng dẫn do máy chủ dựng sẵn vào trang, nên tải lại khi người dùng quay về thẻ đang mở.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Khi `isActive`, làm mới dữ liệu máy chủ mỗi lần thẻ trình duyệt hiện lại hoặc được chọn lại. */
export function useRefreshOnReturn(isActive: boolean): void {
  const router = useRouter();
  useEffect(() => {
    if (!isActive) return undefined;
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [isActive, router]);
}
