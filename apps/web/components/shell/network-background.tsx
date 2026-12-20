"use client";

import { useEffect, useRef } from "react";

// Nền "mạng lưới điểm nối" của trang chủ khách: chấm xám nhạt trôi chậm, nối nhau bằng đường mảnh
// khi ở gần, và nối tới con trỏ chuột khi rê gần. Canvas cố định sau nội dung, không nhận chuột.
// Giảm chuyển động: vẽ một lần, đứng yên. Thẻ trình duyệt ẩn: dừng vẽ.
// Dịu mắt (#360): chấm và đường nhạt hơn, ít chấm hơn trên điện thoại, và khi đã cuộn qua màn hình
// đầu thì nền mờ đi và đứng yên để không giành sự chú ý với chữ, cũng đỡ tốn pin.

const LINK = 130;
const POINTER = 180;
const DENSITY = 11000; // px² cho mỗi chấm
const MAX_POINTS = 120;
// Màn hẹp: thưa hơn để nền không dày đặc sau chữ.
const DENSITY_NARROW = 16000;
const MAX_POINTS_NARROW = 45;

interface Dot {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

export function NetworkBackground({ paused }: { paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (paused || !canvas || !context) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let dots: Dot[] = [];
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;
    let scale = 1;
    let calm = false;

    const seed = () => {
      scale = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(window.innerWidth * scale);
      canvas.height = Math.round(window.innerHeight * scale);
      const narrow = window.innerWidth < 640;
      const count = Math.min(
        narrow ? MAX_POINTS_NARROW : MAX_POINTS,
        Math.round((window.innerWidth * window.innerHeight) / (narrow ? DENSITY_NARROW : DENSITY)),
      );
      dots = Array.from({ length: count }, () => ({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: (Math.random() - 0.5) * 0.25,
        vy: (Math.random() - 0.5) * 0.25,
      }));
    };

    const draw = () => {
      const { width, height } = canvas;
      const link = LINK * scale;
      const near = POINTER * scale;
      context.clearRect(0, 0, width, height);
      if (!reduce.matches && !calm) {
        for (const d of dots) {
          d.x += d.vx * scale;
          d.y += d.vy * scale;
          if (d.x < 0 || d.x > width) d.vx *= -1;
          if (d.y < 0 || d.y > height) d.vy *= -1;
        }
      }
      context.lineWidth = scale;
      for (let i = 0; i < dots.length; i++) {
        const a = dots[i]!;
        for (let j = i + 1; j < dots.length; j++) {
          const b = dots[j]!;
          const distance = Math.hypot(a.x - b.x, a.y - b.y);
          if (distance < link) {
            context.strokeStyle = `rgba(100, 116, 139, ${0.14 * (1 - distance / link)})`;
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
            context.stroke();
          }
        }
        if (pointer) {
          const distance = Math.hypot(a.x - pointer.x, a.y - pointer.y);
          if (distance < near) {
            context.strokeStyle = `rgba(29, 78, 216, ${0.3 * (1 - distance / near)})`;
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(pointer.x, pointer.y);
            context.stroke();
          }
        }
      }
      context.fillStyle = "rgba(148, 163, 184, 0.7)";
      for (const d of dots) {
        context.beginPath();
        context.arc(d.x, d.y, 1.6 * scale, 0, Math.PI * 2);
        context.fill();
      }
    };

    let last = 0;
    const loop = (time: number) => {
      if (time - last >= 1000 / 30) {
        draw();
        last = time;
      }
      frame = requestAnimationFrame(loop);
    };
    const restart = () => {
      cancelAnimationFrame(frame);
      pointer = null;
      if (document.hidden) return;
      draw();
      if (!reduce.matches && !calm) frame = requestAnimationFrame(loop);
    };
    const scroll = () => {
      const next = window.scrollY > window.innerHeight * 0.8;
      if (next === calm) return;
      calm = next;
      canvas.dataset.calm = String(calm);
      restart();
    };
    const resize = () => {
      seed();
      restart();
    };
    const move = (event: PointerEvent) => {
      if (reduce.matches || calm || event.pointerType !== "mouse") return;
      pointer = { x: event.clientX * scale, y: event.clientY * scale };
    };
    const leave = () => {
      pointer = null;
    };

    seed();
    scroll();
    restart();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", scroll, { passive: true });
    window.addEventListener("pointermove", move, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    document.addEventListener("visibilitychange", restart);
    reduce.addEventListener("change", restart);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", scroll);
      window.removeEventListener("pointermove", move);
      document.documentElement.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", restart);
      reduce.removeEventListener("change", restart);
    };
  }, [paused]);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 h-dvh w-screen transition-opacity duration-500 data-[calm=true]:opacity-40"
    />
  );
}
