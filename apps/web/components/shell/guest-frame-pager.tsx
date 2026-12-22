"use client";

import { useEffect } from "react";

// Cuộn trên trang chủ khách luôn tự do: không chặn lăn chuột, bàn di hay phím. Chỉ khi người dùng đã
// dừng tay, trang mới trượt nốt cho khít khung: lướt nhẹ thì sang khung kế tiếp, cuộn dài thì đứng yên
// tại chỗ trừ khi đã rất gần một khung. Lướt tiếp hoặc bấm vào trang là ngắt ngay. Không dùng scroll-snap
// của CSS vì một nấc chuột ngắn hơn nửa khung nên bị kéo ngược. Chỉ chạy trên máy tính dùng chuột khi
// các khung cao đúng một màn hình (guest-frame.module.css) và người dùng không giảm chuyển động.
const ACTIVE =
  "(min-width: 64rem) and (min-height: 680px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";
/** Sai số vị trí cho phép khi so một khung đã nằm đúng chỗ. */
const SLACK = 8;
/** Ngừng lăn chừng này thì coi như đã dừng tay (quán tính của bàn di cũng đã hết). */
const IDLE_MS = 130;
const SLIDE_MS = 520;
/** Đi chưa quá nửa màn hình là lướt nhẹ; dài hơn là đang tự cuộn. */
const LIGHT_SWIPE = 0.5;
/** Cuộn dài mà dừng cách khung không quá chừng này màn hình thì mới trượt nốt. */
const NEAR = 0.12;

/** Nối tiếp đà cuộn sẵn có rồi chậm dần. */
const ease = (t: number) => 1 - (1 - t) ** 3;

export interface FrameBox {
  readonly top: number;
  readonly bottom: number;
}

export interface View {
  readonly height: number;
  readonly header: number;
  readonly max: number;
}

const stopsOf = (frames: readonly FrameBox[], view: View) =>
  frames.map((frame, i) => (i === 0 ? 0 : Math.min(view.max, Math.round(frame.top - view.header))));

/**
 * Vị trí cuộn kế tiếp, tính theo tọa độ trang. `null` khi nên để trình duyệt tự cuộn: đang đọc dở khung
 * cao hơn màn hình (ví dụ mở nhiều câu hỏi), hoặc đã ở đầu hay cuối trang.
 */
export function nextStop(
  frames: readonly FrameBox[],
  direction: 1 | -1,
  y: number,
  view: View,
): number | null {
  const stops = stopsOf(frames, view);
  const current = stops.findLastIndex((stop) => stop <= y + SLACK);
  const frame = frames[current];
  if (!frame) return null;
  const isTall = frame.bottom - frame.top > view.height - view.header + SLACK;
  if (direction === 1) {
    if (isTall && frame.bottom > y + view.height + SLACK) return null;
    const next = stops[current + 1] ?? view.max;
    return next > y + SLACK ? next : null;
  }
  if (y > stops[current]! + SLACK) return isTall ? null : stops[current]!;
  return stops[current - 1] ?? null;
}

/** Nơi trượt nốt tới sau khi người dùng cuộn từ `from` tới `y` rồi dừng; `null` là đứng yên. */
export function settleStop(
  frames: readonly FrameBox[],
  from: number,
  y: number,
  view: View,
): number | null {
  const moved = y - from;
  if (moved === 0) return null;
  if (Math.abs(moved) <= view.height * LIGHT_SWIPE) {
    const target = nextStop(frames, moved > 0 ? 1 : -1, from, view);
    // Không bao giờ kéo ngược chiều vừa lướt.
    return target !== null && (target - y) * moved > 0 ? target : null;
  }
  const near = stopsOf(frames, view).find((stop) => Math.abs(stop - y) <= view.height * NEAR);
  return near === undefined || near === y ? null : near;
}

export function GuestFramePager() {
  useEffect(() => {
    const media = matchMedia(ACTIVE);
    let frame = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Vị trí đứng yên gần nhất. Không đọc trong lúc lăn: trình duyệt có thể cuộn trước khi báo `wheel`. */
    let rest = window.scrollY;
    let wheeled = false;

    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      frame = 0;
    };
    const slideTo = (target: number) => {
      const origin = window.scrollY;
      let start: number | undefined;
      const step = (now: number) => {
        start ??= now;
        const t = Math.min(1, (now - start) / SLIDE_MS);
        window.scrollTo({ top: origin + (target - origin) * ease(t), behavior: "instant" });
        rest = window.scrollY;
        frame = t < 1 ? requestAnimationFrame(step) : 0;
      };
      frame = requestAnimationFrame(step);
    };
    const settle = () => {
      const y = window.scrollY;
      const start = rest;
      // Máy chậm có thể chưa kịp cuộn: sự kiện scroll sẽ hẹn lại.
      if (start === y) return;
      const swiped = wheeled;
      wheeled = false;
      rest = y;
      if (!swiped) return;
      const frames = Array.from(document.querySelectorAll("[data-guest-frame]"), (node) => {
        const box = node.getBoundingClientRect();
        return { top: box.top + y, bottom: box.bottom + y };
      });
      const target = settleStop(frames, start, y, {
        height: window.innerHeight,
        header: document.querySelector("header")?.offsetHeight ?? 0,
        max: document.documentElement.scrollHeight - window.innerHeight,
      });
      if (target !== null) slideTo(target);
    };
    const onWheel = (event: WheelEvent) => {
      if (!media.matches || event.ctrlKey || event.shiftKey) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      stop();
      wheeled = true;
      timer = setTimeout(settle, IDLE_MS);
    };
    // Trình duyệt còn cuộn mượt nốt nấc chuột cuối thì chờ tới khi đứng hẳn.
    const onScroll = () => {
      if (frame !== 0) return;
      clearTimeout(timer);
      timer = setTimeout(settle, IDLE_MS);
    };
    const cancel = () => {
      stop();
      wheeled = false;
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("keydown", cancel);
    window.addEventListener("pointerdown", cancel);
    return () => {
      cancel();
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("pointerdown", cancel);
    };
  }, []);
  return null;
}
