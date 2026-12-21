// Biểu tượng nội tuyến dùng chung. Luôn đi kèm chữ (không chỉ dựa vào màu, design-system.md §1),
// nên đặt aria-hidden để trình đọc màn hình không đọc lặp.
import type { ReactNode } from "react";

export type IconName =
  | "check"
  | "alert"
  | "x"
  | "info"
  | "dot"
  | "spinner"
  | "clock"
  | "lock"
  | "inbox"
  | "calendar"
  | "chat"
  | "arrow-right"
  | "more"
  | "flag"
  | "eye-off"
  | "mask";

const PATHS: Record<Exclude<IconName, "spinner">, ReactNode> = {
  check: <path d="M4 10.5 8 14.5 16 6.5" />,
  alert: (
    <>
      <path d="M10 3.5 18 17H2Z" />
      <path d="M10 8.5v3.5M10 14.5v.01" />
    </>
  ),
  x: <path d="M5 5l10 10M15 5 5 15" />,
  info: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 9v5M10 6.5v.01" />
    </>
  ),
  dot: <circle cx="10" cy="10" r="3.5" fill="currentColor" />,
  clock: (
    <>
      <circle cx="10" cy="10" r="7.5" />
      <path d="M10 6v4l2.75 1.75" />
    </>
  ),
  lock: (
    <>
      <rect x="4.5" y="9" width="11" height="8" rx="1.5" />
      <path d="M6.5 9V6.5a3.5 3.5 0 0 1 7 0V9" />
    </>
  ),
  inbox: (
    <>
      <path d="M3.5 11.5 5.5 5h9l2 6.5v4h-13v-4Z" />
      <path d="M3.5 11.5h4l1 1.5h3l1-1.5h4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.5" y="4.5" width="13" height="12" rx="2" />
      <path d="M6.5 2.75v3M13.5 2.75v3M3.5 8.5h13" />
    </>
  ),
  chat: (
    <path d="M4 4.5h12a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8l-4 3v-3H4A1.5 1.5 0 0 1 2.5 13V6A1.5 1.5 0 0 1 4 4.5Z" />
  ),
  "arrow-right": <path d="M4 10h12M11.5 5.5 16 10l-4.5 4.5" />,
  more: (
    <>
      <circle cx="4.5" cy="10" r="0.75" fill="currentColor" />
      <circle cx="10" cy="10" r="0.75" fill="currentColor" />
      <circle cx="15.5" cy="10" r="0.75" fill="currentColor" />
    </>
  ),
  flag: <path d="M4.5 17.5v-14M4.5 4h10l-2.5 3.5 2.5 3.5h-10" />,
  "eye-off": (
    <path d="M3 3l14 14M8.2 5.3A8 8 0 0 1 10 5c4.5 0 7.5 5 7.5 5a14 14 0 0 1-2.2 2.7M12.1 12.2A3 3 0 0 1 7.8 7.9M5.3 6.6C3.6 7.9 2.5 10 2.5 10s3 5 7.5 5a7.6 7.6 0 0 0 3.2-.7" />
  ),
  mask: (
    <>
      <path d="M2.5 6.5h15c0 4.5-2.5 7-7.5 7s-7.5-2.5-7.5-7Z" />
      <path d="M6.5 9.5h1.5M12 9.5h1.5" />
    </>
  ),
};

export function Icon({ name, className }: { name: IconName; className?: string }) {
  if (name === "spinner") {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        className={`size-4 shrink-0 animate-spin motion-reduce:animate-none ${className ?? ""}`}
      >
        <circle
          cx="10"
          cy="10"
          r="7.5"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.3"
          strokeWidth="2.5"
        />
        <path
          d="M17.5 10A7.5 7.5 0 0 0 10 2.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
        />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`size-4 shrink-0 ${className ?? ""}`}
    >
      {PATHS[name]}
    </svg>
  );
}
