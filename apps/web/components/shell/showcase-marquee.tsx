"use client";

import Image from "next/image";
import { useState, type CSSProperties, type ReactNode } from "react";

import { COMPETITION_TEMPLATE_LABELS } from "@/components/competitions/portal-model";

import { paths } from "./navigation";
import styles from "./showcase-marquee.module.css";

// Ba hàng thẻ chạy ngang dưới hero của khách. Chỉ dùng điều có thật trong hệ thống: chức năng đã có,
// loại cuộc thi (COMPETITION_TEMPLATE_LABELS), bốn mảng mạnh của phiên ghép đội (DROP_AXIS_LABELS),
// các vai trò và 9 trường thành viên. Không có tên đối tác hay số liệu tự đặt.

type Glyph = keyof typeof paths | "check" | "upload" | "lock" | "key";

const GLYPHS: Record<Glyph, string> = {
  ...paths,
  check: "M5 12.5 10 17.5 19 7.5",
  upload: "M12 16V4m-5 5 5-5 5 5M4 15v4q0 1 1 1h14q1 0 1-1v-4",
  lock: "M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3",
  key: "M15 9a3 3 0 1 0 0 .1M12.5 11.5 4 20m3-3 2 2m-4-4 2 2",
};

interface Item {
  readonly label: string;
  readonly mark: ReactNode;
}

const glyph = (name: Glyph, tint: string, ink: string): ReactNode => (
  <span className={styles.icon} style={{ backgroundColor: tint, color: ink }}>
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={GLYPHS[name]} />
    </svg>
  </span>
);

const dot = (color: string): ReactNode => (
  <span aria-hidden="true" className={styles.dot} style={{ backgroundColor: color }} />
);

const FEATURES: readonly Item[] = [
  { label: "Phiên ghép đội 20:00", mark: glyph("chat", "#eff6ff", "#1d4ed8") },
  { label: "Trò chuyện ẩn danh 12 phút", mark: glyph("lock", "#f5f3ff", "#6d28d9") },
  { label: "Mã mời đội 6 ký tự", mark: glyph("key", "#fff7ed", "#c2410c") },
  { label: "Huy hiệu xác thực ĐHĐN", mark: glyph("check", "#f0fdf4", "#15803d") },
  { label: "Danh sách kiểm tra trước khi nộp", mark: glyph("upload", "#ecfeff", "#0e7490") },
  { label: "Kết quả công khai", mark: glyph("chart", "#fdf2f8", "#be185d") },
  { label: "Hồ sơ năng lực", mark: glyph("profile", "#eef2ff", "#4338ca") },
  { label: "Nghiên cứu khoa học", mark: glyph("lab", "#ecfdf5", "#047857") },
];

const AXES = [
  ["Công nghệ", "#1d4ed8"],
  ["Kinh doanh", "#c2410c"],
  ["Con người", "#be185d"],
  ["Vận hành", "#047857"],
] as const;

const KINDS: readonly Item[] = [
  ...Object.values(COMPETITION_TEMPLATE_LABELS).map((label) => ({
    label,
    mark: glyph("trophy", "#fffbeb", "#b45309"),
  })),
  ...AXES.map(([axis, color]) => ({ label: `Mảng ${axis}`, mark: dot(color) })),
  ...["Sinh viên", "Trưởng nhóm", "Cố vấn", "Giám khảo", "Ban tổ chức"].map((label) => ({
    label,
    mark: glyph("people", "#f1f5f9", "#334155"),
  })),
];

const SCHOOLS: readonly Item[] = [
  ["DUT", "ĐH Bách khoa"],
  ["DUE", "ĐH Kinh tế"],
  ["VKU", "ĐH CNTT & TT Việt - Hàn"],
  ["UTE", "ĐH Sư phạm Kỹ thuật"],
  ["UED", "ĐH Sư phạm"],
  ["UFLS", "ĐH Ngoại ngữ"],
  ["SMP", "ĐH Y - Dược"],
  ["VNUK", "Viện NC & ĐT Việt - Anh"],
  ["UDCK", "Phân hiệu tại Kon Tum"],
].map(([code, name]) => ({
  label: name!,
  mark: (
    <Image
      src={`/schools/${code!.toLowerCase()}.png`}
      alt=""
      width={30}
      height={30}
      className="shrink-0"
    />
  ),
}));

const ROWS: readonly { label: string; items: readonly Item[]; reverse: boolean; speed: string }[] =
  [
    { label: "Chức năng", items: FEATURES, reverse: false, speed: "52s" },
    { label: "Loại cuộc thi, mảng và vai trò", items: KINDS, reverse: true, speed: "60s" },
    { label: "Trường thành viên", items: SCHOOLS, reverse: false, speed: "70s" },
  ];

function Pills({ items, copy }: { readonly items: readonly Item[]; readonly copy?: boolean }) {
  return (
    <ul className={`${styles.group} ${copy ? styles.copy : ""}`} aria-hidden={copy || undefined}>
      {items.map((item) => (
        <li key={item.label} className={styles.pill}>
          {item.mark}
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Băng chuyền dưới hero: hai bản lặp mỗi hàng, bản thứ hai ẩn với trình đọc màn hình. */
export function ShowcaseMarquee() {
  const [paused, setPaused] = useState(false);
  const label = paused ? "Chạy tiếp băng chuyền" : "Tạm dừng băng chuyền";
  return (
    <section aria-label="Có gì trên UD_NEXUS" className={styles.marquee} data-paused={paused}>
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="text-sm font-semibold text-muted">Có gì trên UD_NEXUS</p>
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          aria-pressed={paused}
          aria-label={label}
          title={label}
          className={`${styles.toggle} inline-flex shrink-0 size-11 items-center justify-center rounded-full border border-border-control bg-surface text-text shadow-sm hover:border-primary hover:text-primary`}
        >
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
            {paused ? <path d="M7 5v14l12-7z" /> : <path d="M7 5h4v14H7zm6 0h4v14h-4z" />}
          </svg>
        </button>
      </div>
      {ROWS.map((row) => (
        <div
          key={row.label}
          role="group"
          aria-label={row.label}
          className={`${styles.row} ${row.reverse ? styles.reverse : ""}`}
          style={{ "--speed": row.speed } as CSSProperties}
        >
          <div className={styles.track}>
            <Pills items={row.items} />
            <Pills items={row.items} copy />
          </div>
        </div>
      ))}
    </section>
  );
}
