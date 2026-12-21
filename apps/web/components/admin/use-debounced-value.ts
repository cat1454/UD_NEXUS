"use client";

import { useEffect, useState } from "react";

/** Trả về giá trị chỉ sau khi người dùng ngừng thay đổi `delayMs` mili giây (ô tìm kiếm không gửi theo từng phím). */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
