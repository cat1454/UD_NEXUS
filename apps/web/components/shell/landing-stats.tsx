"use client";

import { useEffect, useRef, useState } from "react";

import {
  loadPublicStats,
  MOCK_STATS_LOADED,
  useLoaded,
  type PublicStats,
} from "./public-landing-data";

// Con số tổng của hệ thống cho khách. Chỉ hiện khi có dữ liệu: API công khai thật, hoặc dữ liệu mẫu
// khi bật cờ NEXT_PUBLIC_LANDING_MOCKS (gắn nhãn "Dữ liệu mẫu"). Số chạy từ 0 khi cuộn tới, trừ khi
// bật giảm chuyển động. API còn trả số trường có sinh viên tham gia; không hiện vì dễ hiểu nhầm với
// "9 trường thành viên" ở hero.

const ITEMS: readonly (readonly [keyof PublicStats, string])[] = [
  ["openCompetitions", "Cuộc thi đang mở"],
  ["teams", "Đội đã lập"],
  ["students", "Sinh viên tham gia"],
];

/** Dưới mức này con số nhỏ làm khách e ngại hơn là tin tưởng, nên cả mục được ẩn. */
export const MIN_STUDENTS_FOR_STATS = 50;

export function hasEnoughStats(stats: PublicStats): boolean {
  return stats.students >= MIN_STUDENTS_FOR_STATS;
}

const NUMBER = new Intl.NumberFormat("vi-VN");

function CountUp({ value }: { readonly value: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [shown, setShown] = useState(value);
  useEffect(() => {
    const node = ref.current;
    if (!node || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    setShown(0);
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      observer.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / 1200);
        setShown(Math.round(value * (1 - (1 - t) ** 3)));
        if (t < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [value]);
  return (
    <span ref={ref} aria-hidden="true">
      {NUMBER.format(shown)}
    </span>
  );
}

export function LandingStats() {
  const loaded = useLoaded(loadPublicStats, MOCK_STATS_LOADED);
  if (!loaded || !hasEnoughStats(loaded.data)) return null;
  return (
    <section aria-labelledby="con-so" className="mt-12">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="con-so" className="text-xl md:text-2xl">
          Số liệu hôm nay
        </h2>
        {loaded.source === "mock" && (
          <span className="rounded-full bg-warning-subtle px-3 py-0.5 text-sm font-semibold text-warning">
            Dữ liệu mẫu
          </span>
        )}
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
        {ITEMS.map(([key, label]) => (
          <div
            key={key}
            className="flex flex-col justify-between rounded-2xl border border-border bg-surface p-3 shadow-sm sm:p-5"
          >
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="mt-1 font-mono text-3xl font-semibold text-primary md:text-4xl">
              <span className="sr-only">{NUMBER.format(loaded.data[key])}</span>
              <CountUp value={loaded.data[key]} />
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
