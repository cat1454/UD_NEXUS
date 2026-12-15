import { useEffect, useRef, useState } from "react";
import styles from "./mascot.module.css";

const activities = [
  ["read", 4000],
  ["nap", 4000],
  ["plane", 3000],
  ["hat", 2000],
  ["star", 2500],
  ["wash", 3000],
  ["idea", 2000],
  ["wave", 2000],
  ["music", 4000],
  ["type", 4000],
] as const;
type Activity = (typeof activities)[number][0];

export function useMascotActivity(available: boolean) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const recent = useRef<Activity[]>([]);

  useEffect(() => {
    if (!available) return;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number;
    function schedule() {
      if (document.hidden || motion.matches) return;
      timer = window.setTimeout(
        () => {
          const choices = activities.filter(([name]) => !recent.current.includes(name));
          const [name, duration] = choices[Math.floor(Math.random() * choices.length)]!;
          recent.current = [name, ...recent.current].slice(0, 2);
          setActivity(name);
          timer = window.setTimeout(() => {
            setActivity(null);
            schedule();
          }, duration);
        },
        12000 + Math.random() * 13000,
      );
    }
    function reset() {
      clearTimeout(timer);
      setActivity(null);
      schedule();
    }
    schedule();
    document.addEventListener("visibilitychange", reset);
    motion.addEventListener("change", reset);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", reset);
      motion.removeEventListener("change", reset);
    };
  }, [available]);

  return { activity: available ? activity : null, interrupt: () => setActivity(null) };
}

function Paw() {
  return (
    <g className={styles.paw}>
      <path fill="#372945" d="M0 2h2V0h4v2h1v8H1V7H0z" />
      <path fill="#ff994f" d="M2 2h4v7H2z" />
      <path fill="#ffedc2" d="M1 2h5v3H1z" />
      <path fill="#e87865" d="M2 3h2v2H2z" />
    </g>
  );
}

export function MascotActivity({ name }: { name: Activity }) {
  switch (name) {
    case "read":
      return (
        <g className={styles.book}>
          <path fill="#143f87" d="M4 20h8v1h7v-1h8v10h-9v1h-5v-1H4z" />
          <path fill="#fff3cd" d="M5 18h7v1h3v9h-3v-1H5zm21 0h-7v1h-3v9h3v-1h7z" />
          <path stroke="#b2815f" d="M7 21h5m-5 3h4m8-3h5m-4 3h4" />
          <path className={styles.page} fill="#ffda84" d="M16 19l8-3v9l-8 3z" />
          <path fill="#ec8746" d="M3 23h4v4H3zm21 0h4v4h-4z" />
        </g>
      );
    case "nap":
      return (
        <g className={styles.dream} stroke="#304c9a" strokeWidth="1.5" fill="none">
          <path d="M20 -3h4l-4 4h4m-1-12h6l-6 6h6" />
        </g>
      );
    case "plane":
      return (
        <>
          <Paw />
          <g className={styles.plane}>
            <path fill="#1746bd" d="M0 4 15 0 8 11 5 7Z" />
            <path fill="#8fddff" d="M5 7 15 0 7 8 8 11Z" />
          </g>
        </>
      );
    case "hat":
    case "wash":
    case "wave":
      return <Paw />;
    case "star":
      return (
        <g className={styles.star}>
          <path fill="#ffb81c" stroke="#ad5a0b" d="M16 -15l2 4 5 1-4 3 1 5-4-3-4 3 1-5-4-3 5-1z" />
          <path stroke="#ff9422" strokeWidth="2" d="M5 -10h3m16 0h3M7 -5h2m13 0h2" />
        </g>
      );
    case "idea":
      return (
        <g className={styles.bulb}>
          <path fill="#ffd446" stroke="#b8630d" d="M12 -14h7v2h2v6h-2v3h-7v-3h-2v-6h2z" />
          <path fill="#26365b" d="M13 -3h5v2h-5z" />
          <path stroke="white" strokeWidth="2" d="M13 -8v-3h2" />
          <path stroke="#f59e0b" strokeWidth="2" d="M4 -9h3m17 0h3M6 -16l2 2m17-2-2 2" />
        </g>
      );
    case "music":
      return (
        <>
          <path fill="#243259" d="M3 10h2V7h3V5h15v2h3v3h2v2h2v7h-7v-8h1V8H7v3h1v8H1v-7h2z" />
          <path fill="#33c8c8" d="M2 13h4v5H2zm23 0h4v5h-4z" />
          <path
            className={styles.notes}
            fill="#1d4ed8"
            d="M3 2h4v7H3V6h2V4H3zm21-5h7v8h-4V2h2v-3h-3v8h-4V4h2z"
          />
        </>
      );
    case "type":
      return (
        <>
          <g className={styles.keys} fill="#ffb55f">
            <path d="M4 20h5v5H4zm18 1h5v5h-5z" />
          </g>
          <path fill="#293959" d="M6 20h19v9h2v2H4v-2h2z" />
          <path fill="#87b6ec" d="M7 21h17v7H7z" />
          <path fill="white" d="M15 22h1v2h2v1h-2v2h-1v-2h-2v-1h2z" />
        </>
      );
  }
}
