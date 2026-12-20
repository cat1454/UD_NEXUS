"use client";

import { useEffect, useRef, useState } from "react";

// Menu các phần của trang chủ khách, đặt trong thanh trên cùng. Màn hình rộng: hàng liên kết, phần
// đang xem được tô đậm. Màn hình hẹp: nút "Các phần" mở danh sách. Mỗi liên kết trỏ tới tiêu đề
// (h2) của phần đó trên trang.

export const LANDING_SECTIONS = [
  ["dang-mo-dang-ky", "Cuộc thi mở"],
  ["chin-truong", "9 trường"],
  ["tinh-nang", "Tính năng"],
  ["hanh-trinh", "Cách hoạt động"],
  ["vai-tro", "Vai trò"],
  ["hoi-dap", "Hỏi đáp"],
] as const;

type SectionId = (typeof LANDING_SECTIONS)[number][0];

/** Phần đang xem: phần cuối cùng có tiêu đề đã vượt qua 35% chiều cao màn hình. */
export function currentSection(
  tops: readonly (readonly [SectionId, number])[],
  viewport: number,
): SectionId | null {
  let current: SectionId | null = null;
  for (const [id, top] of tops) if (top <= viewport * 0.35) current = id;
  return current;
}

function useCurrentSection(): SectionId | null {
  const [active, setActive] = useState<SectionId | null>(null);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const tops = LANDING_SECTIONS.flatMap(([id]) => {
        const heading = document.getElementById(id);
        const box = (heading?.closest("section") ?? heading)?.getBoundingClientRect();
        return box ? [[id, box.top] as const] : [];
      });
      setActive(currentSection(tops, window.innerHeight));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);
  return active;
}

const LINK =
  "inline-flex min-h-touch items-center rounded-lg px-3 text-sm font-medium text-muted hover:bg-primary-subtle hover:text-primary aria-[current]:bg-primary-subtle aria-[current]:font-semibold aria-[current]:text-primary";

export function SectionMenu() {
  const active = useCurrentSection();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Đóng khi bấm ra ngoài hoặc nhấn Escape (trả focus về nút).
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const links = (onPick?: () => void) =>
    LANDING_SECTIONS.map(([id, label]) => (
      <li key={id}>
        <a
          href={`#${id}`}
          aria-current={active === id ? "true" : undefined}
          onClick={onPick}
          className={LINK}
        >
          {label}
        </a>
      </li>
    ));

  return (
    <>
      <nav aria-label="Các phần của trang" className="hidden xl:block">
        <ul className="flex items-center gap-1">{links()}</ul>
      </nav>
      <div ref={box} className="relative xl:hidden">
        <button
          ref={button}
          type="button"
          aria-expanded={open}
          aria-controls="cac-phan-trang"
          onClick={() => setOpen(!open)}
          className="inline-flex min-h-touch items-center gap-2 rounded-lg border border-border-control bg-surface px-3 text-sm font-medium hover:border-primary hover:text-primary"
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          >
            <path d={open ? "M6 6l12 12M18 6 6 18" : "M4 7h16M4 12h16M4 17h16"} />
          </svg>
          <span className="max-sm:sr-only">Các phần</span>
        </button>
        <nav
          id="cac-phan-trang"
          aria-label="Các phần của trang"
          hidden={!open}
          className="absolute left-1/2 z-(--z-dropdown) mt-2 w-60 -translate-x-1/2 rounded-xl border border-border bg-surface p-1 shadow-md"
        >
          <ul className="grid">{links(() => setOpen(false))}</ul>
        </nav>
      </div>
    </>
  );
}
