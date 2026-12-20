import type { CSSProperties } from "react";

import styles from "./guest-hero.module.css";

// Hình minh họa ở hero của khách: 9 trường xếp thành vòng, ba sinh viên ở ba trường bay vào giữa và
// thành một đội liên trường. Chỉ trang trí (aria-hidden); nội dung thật nằm ở tiêu đề và đoạn mô tả.
// Tọa độ tính theo cqi của khung vuông: 1cqi = 1% cạnh khung.

const SCHOOLS = [
  ["DUT", "#e8573c"],
  ["DUE", "#f08a24"],
  ["VKU", "#f4b23a"],
  ["UTE", "#9bc53d"],
  ["UED", "#1aa37a"],
  ["UFLS", "#1b9aaa"],
  ["SMP", "#4a4fd8"],
  ["VNUK", "#7b4bd8"],
  ["UDCK", "#d64593"],
] as const;

const RADIUS = 40;
// Ba trường ở ba phía của vòng bay vào giữa; vị trí cuối là ba đỉnh tam giác trên thẻ đội.
const JOINS: Readonly<Record<number, readonly [number, number]>> = {
  0: [50, 27],
  3: [65, 37],
  6: [35, 37],
};

const round = (n: number) => Math.round(n * 10) / 10;

export function TeamForming() {
  return (
    <div aria-hidden="true" className={styles.scene}>
      <span className={styles.ring} />
      <span className={`${styles.ring} ${styles.ringInner}`} />
      <svg className={styles.links} viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d="M50 27 65 37 35 37Z M50 27V52" pathLength={1} />
      </svg>
      <span className={styles.pulse} />
      {SCHOOLS.map(([code, color], index) => {
        const angle = ((index * 40 - 90) * Math.PI) / 180;
        const orbit = [50 + RADIUS * Math.cos(angle), 50 + RADIUS * Math.sin(angle)] as const;
        const join = JOINS[index];
        const [x, y] = join ?? orbit;
        return (
          <span
            key={code}
            className={`${styles.chip} ${join ? styles.joiner : styles.orbiter}`}
            style={
              {
                left: `${round(x)}cqi`,
                top: `${round(y)}cqi`,
                borderColor: color,
                "--dx": `${round(orbit[0] - x)}cqi`,
                "--dy": `${round(orbit[1] - y)}cqi`,
                "--delay": `${index * 60}ms`,
              } as CSSProperties
            }
          >
            {code}
          </span>
        );
      })}
      <span className={styles.team}>
        <span className={styles.teamTitle}>Đội liên trường</span>
        <span className={styles.teamMeta}>DUT · UTE · SMP</span>
        <span className={styles.badge}>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.4">
            <path d="M4 10.5 8 14.5 16 6.5" />
          </svg>
          Đủ điều kiện
        </span>
      </span>
    </div>
  );
}
