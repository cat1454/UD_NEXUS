"use client";

import { useSearchParams } from "next/navigation";

/** Đọc tham số đang có trên URL; thiếu thì trả chuỗi rỗng. */
export function useUrlParams(): (name: string) => string {
  // Ngoài App Router (test dựng riêng một component) hook trả null.
  const params = useSearchParams() as URLSearchParams | null;
  return (name) => params?.get(name) ?? "";
}
