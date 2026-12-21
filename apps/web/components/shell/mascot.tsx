"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  clamp,
  destination,
  home,
  offset,
  resolve,
  restore,
  save,
  type Point,
} from "./mascot-position";
import { MascotActivity, useMascotActivity } from "./mascot-activity";
import { isFocusScreen } from "./navigation";
import styles from "./mascot.module.css";

type Phase = "idle" | "hold" | "drag" | "parachute" | "rocket" | "land";

function samePoint(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y && a.perch === b.perch;
}

export function Mascot() {
  const pathname = usePathname() ?? "/";
  if (isFocusScreen(pathname)) return null;
  return <MascotStage pathname={pathname} />;
}

function MascotStage({ pathname }: { readonly pathname: string }) {
  const area = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: number; start: Point; origin: Point } | null>(null);
  const moved = useRef(false);
  const frame = useRef(0);
  const parked = useRef(home);
  const [position, setPosition] = useState(home);
  const [phase, setPhase] = useState<Phase>("idle");
  const [lean, setLean] = useState(0);

  const [greetingPath, setGreetingPath] = useState<string | null>(null);
  const open = greetingPath === pathname;
  const { activity, interrupt } = useMascotActivity(phase === "idle" && !open);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setGreetingPath(null), 2500);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!parked.current.perch && parked.current !== home) return;
    const id = requestAnimationFrame(() => {
      if (area.current && !drag.current && !frame.current) {
        const next = resolve(area.current, parked.current);
        setPosition((prev) => (samePoint(prev, next) ? prev : next));
      }
    });
    return () => cancelAnimationFrame(id);
  }, [pathname]);

  useEffect(() => {
    const saved = restore();
    parked.current = saved;
    let layoutFrame = 0;
    function align() {
      if (!parked.current.perch && parked.current !== home) return;
      cancelAnimationFrame(layoutFrame);
      layoutFrame = requestAnimationFrame(() => {
        if (area.current && !drag.current && !frame.current) {
          const next = resolve(area.current, parked.current);
          setPosition((prev) => (samePoint(prev, next) ? prev : next));
        }
      });
    }
    if (!samePoint(saved, home)) {
      layoutFrame = requestAnimationFrame(() => {
        if (area.current && !drag.current && !frame.current) {
          const next = resolve(area.current, parked.current);
          setPosition((prev) => (samePoint(prev, next) ? prev : next));
        }
      });
    }
    const observer = new ResizeObserver(align);
    observer.observe(area.current!);
    observer.observe(document.body);
    const content = document.querySelector("main");
    const mutations = new MutationObserver(align);
    if (content) mutations.observe(content, { childList: true, subtree: true });
    window.addEventListener("scroll", align);
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    function stopMotion() {
      if (!motion.matches || drag.current || frame.current === 0) return;
      cancelAnimationFrame(frame.current);
      frame.current = 0;
      setPhase("idle");
      align();
    }
    motion.addEventListener("change", stopMotion);
    return () => {
      observer.disconnect();
      mutations.disconnect();
      window.removeEventListener("scroll", align);
      motion.removeEventListener("change", stopMotion);
      cancelAnimationFrame(layoutFrame);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  function stop() {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    setPhase("idle");
  }

  function park(point: Point) {
    setGreetingPath(null);
    interrupt();
    stop();
    parked.current = point;
    setPosition(point);
    save(point);
  }

  function fly(origin: Point, down: boolean) {
    stop();
    interrupt();
    setGreetingPath(null);
    const bounds = area.current!;
    const end = destination(bounds, origin, down);
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return park(end);
    setPhase(down ? "parachute" : "rocket");
    setPosition(origin);
    const start = performance.now();
    const duration = down ? 1950 : 1100;
    const sway = 18 / Math.max(bounds.clientWidth, 1);
    function tick(now: number) {
      const t = clamp((now - start) / duration);
      if (t === 1) {
        const target = resolve(bounds, end);
        park(target);
        setPhase("land");
        return;
      }
      const ease = t * t * (3 - 2 * t);
      const travel = down ? t * (1.25 - 0.25 * t) : t * t * (2 - t);
      const swing = down ? sway * Math.sin(4 * Math.PI * t) * Math.sin(Math.PI * t) : 0;
      setPosition({
        x: clamp(origin.x + (end.x - origin.x) * ease + swing),
        y: origin.y + (end.y - origin.y) * travel,
      });
      frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const dx = event.clientX - current.start.x,
      dy = event.clientY - current.start.y;
    if (!moved.current && Math.hypot(dx, dy) < 5) return;
    moved.current = true;
    setGreetingPath(null);
    setPhase("drag");
    setLean(Math.sign(dx) * 10);
    setPosition(offset(area.current!, current.origin, dx, dy));
  }

  function cancel() {
    if (!drag.current && !frame.current) return;
    drag.current = null;
    stop();
    setPosition(resolve(area.current!, parked.current));
  }

  return (
    <div
      ref={area}
      data-mascot-area=""
      className="pointer-events-none fixed top-20 right-14 bottom-[calc(109px+env(safe-area-inset-bottom))] left-2 z-[5] md:right-[72px] md:bottom-[72px] md:left-4"
    >
      <button
        type="button"
        aria-label="Mèo Nâu"
        data-activity={activity ?? undefined}
        aria-describedby="mascot-help"
        data-phase={phase}
        data-perched={position.perch}
        title="Thả phía trên để bung dù, phía dưới để phóng tên lửa"
        style={{ left: position.x * 100 + "%", top: position.y * 100 + "%", touchAction: "none" }}
        className="pointer-events-auto absolute size-12 cursor-grab rounded-lg select-none active:cursor-grabbing md:size-14"
        onPointerDown={(event) => {
          if (!event.isPrimary || event.button !== 0 || drag.current) return;
          interrupt();
          event.currentTarget.setPointerCapture(event.pointerId);
          stop();
          setPhase("hold");
          moved.current = false;
          drag.current = {
            id: event.pointerId,
            start: { x: event.clientX, y: event.clientY },
            origin: position,
          };
        }}
        onPointerMove={move}
        onPointerUp={(event) => {
          const current = drag.current;
          if (!current || current.id !== event.pointerId) return;
          drag.current = null;
          if (!moved.current) setPhase("idle");
          else
            fly(
              offset(
                area.current!,
                current.origin,
                event.clientX - current.start.x,
                event.clientY - current.start.y,
              ),
              event.clientY < innerHeight / 2,
            );
        }}
        onLostPointerCapture={() => {
          if (drag.current) cancel();
        }}
        onPointerCancel={cancel}
        onClick={(event) => {
          if (event.detail && moved.current) return;
          stop();
          interrupt();
          setGreetingPath(open ? null : pathname);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") return open ? setGreetingPath(null) : cancel();
          if (drag.current) return;
          const step = event.shiftKey ? 48 : 12;
          switch (event.key) {
            case "ArrowLeft":
              park(offset(area.current!, position, -step, 0));
              break;
            case "ArrowRight":
              park(offset(area.current!, position, step, 0));
              break;
            case "ArrowUp":
              park(offset(area.current!, position, 0, -step));
              break;
            case "ArrowDown":
              park(offset(area.current!, position, 0, step));
              break;
            case "Home":
              park(home);
              break;
            case " ":
              fly(position, event.currentTarget.getBoundingClientRect().top < innerHeight / 2);
              break;
            default:
              return;
          }
          event.preventDefault();
        }}
      >
        <span id="mascot-help" className="sr-only">
          Thả ở nửa trên để bung dù, nửa dưới để phóng tên lửa. Dùng phím mũi tên để di chuyển, phím
          cách để bay, Enter để xem lời chào và Home để về vị trí ban đầu.
        </span>
        <svg
          aria-hidden="true"
          viewBox="0 0 32 32"
          shapeRendering="crispEdges"
          className={styles.sprite}
          onAnimationEnd={(event) => {
            if (event.target === event.currentTarget && phase === "land") setPhase("idle");
          }}
        >
          {phase === "rocket" && (
            <g>
              <path fill="#293959" d="M5 19h21v5h2v3h2v8h-5v-2h-4v-2H10v2H6v2H1v-8h2v-3h2z" />
              <path fill="#fc6441" d="M3 28h2v-3h2v6H5v2H3zm25 0h-2v-3h-2v6h2v2h2z" />
              <path fill="#98b3d4" d="M7 25h17v5H7z" />
              <g className={styles.flame}>
                <path fill="#ff6723" d="M10 31h11v6h-2v4h-2v5h-3v-4h-2v-5h-2z" />
                <path fill="#ffdf60" d="M12 31h7v5h-2v4h-3v-4h-2z" />
              </g>
              <path
                className={styles.smoke}
                fill="#8fa4c1"
                d="M7 37h4v4H7zm12 5h5v5h-5zm-9 6h3v3h-3z"
              />
            </g>
          )}
          {phase === "parachute" ? (
            <g className={styles.canopy}>
              <path stroke="#394465" d="M0 -7 10 12M32 -7 22 12M10 -7 13 11M22 -7 19 11" />
              <path fill="#26365b" d="M-1 -6v-6h2v-3h3v-3h5v-2h14v2h5v3h3v3h2v6z" />
              <path fill="#f57442" d="M0 -7v-5h2v-3h3v-2h5v-2h12v2h5v2h3v3h2v5z" />
              <path
                fill="#fff0c5"
                d="M6 -7v-5h2v-3h2v-2h3v-2h2v4h-2v4h-1v4zm20 0v-5h-2v-3h-2v-2h-3v-2h-2v4h2v4h1v4z"
              />
            </g>
          ) : (
            phase !== "rocket" &&
            phase !== "drag" && <path fill="#152754" opacity=".17" d="M4 28h24v2H4z" />
          )}
          <g
            className={styles.cat}
            style={{ transform: phase === "drag" ? "rotate(" + lean + "deg)" : undefined }}
          >
            {phase === "drag" && <path fill="#372945" d="M9 26h5v6H9zm8 0h5v6h-5z" />}
            {/* Đuôi, chân và khăn quàng */}
            <g className={styles.tail}>
              <path fill="#372945" d="M20 24h5v-5h2v-2h4v9h-2v2h-9z" />
              <path fill="#ee833f" d="M21 25h6v-6h2v6h-2v1h-6z" />
              <path fill="#ffedc2" d="M27 19h2v3h-2z" />
            </g>
            <path fill="#372945" d="M8 18h15v11H8z" />
            <path fill="#ee833f" d="M10 19h11v8H10z" />
            <path fill="#ffedc2" d="M12 21h7v6h-7z" />
            <path fill="#372945" d="M14 25h3v4h-3z" />
            <path fill="#2452bf" d="M7 18h17v4h-3v3h-3v-4H7z" />
            <path fill="#62cdff" d="M9 19h12v1H9z" />
            <g className={styles.head}>
              {/* Tai, mặt và mắt */}
              <path fill="#372945" d="M5 5h5v2h3v2h5V7h3V5h5v8h1v5h-2v2H6v-2H4v-5h1z" />
              <path fill="#ff994f" d="M7 7h2v2h3v2h7V9h3V7h2v7h1v3h-2v1H8v-1H6v-3h1z" />
              <path fill="#ffedc2" d="M7 15h5v-1h7v1h5v2h-2v1H9v-1H7z" />
              <g className={styles.eyes}>
                <path fill="#352441" d="M9 12h2v3H9zm11 0h2v3h-2z" />
              </g>
              <path fill="#352441" d="M14 15h3v1h-1v1h-1v-1h-1z" />
              <path fill="#f66b57" d="M7 15h2v1H7zm15 0h2v1h-2z" />
              {/* Mũ tốt nghiệp và tua vàng */}
              <g className={styles.hat}>
                <path fill="#192b53" d="M5 4h4V2h5V1h4v1h5v2h4v2h-5v4H10V6H5z" />
                <path fill="#3870e6" d="M9 4h5V3h4v1h5v1h-5v1h-4V5H9z" />
                <path fill="#f9bc31" d="M16 4h2v1h10v5h1v3h-4v-3h1V6H16z" />
              </g>
            </g>
          </g>
          {activity && <MascotActivity name={activity} />}
        </svg>
      </button>
      <div role="status">
        {open && (
          <p
            className={styles.greeting}
            style={{
              left: `clamp(0px, calc(${position.x * 100}% - 76px), max(0px, 100% - 204px))`,
              top: position.y * 100 + "%",
              transform: position.y < 0.4 ? "translateY(60px)" : "translateY(calc(-100% - 8px))",
            }}
          >
            Bạn đang tìm đồng đội à?
          </p>
        )}
      </div>
    </div>
  );
}
