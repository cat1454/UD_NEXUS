"use client";

import Image from "next/image";
import { useEffect, useState, type CSSProperties } from "react";

import styles from "./guest-hero.module.css";
import {
  FIRST_GROUP,
  groupTitle,
  layout,
  pickGroup,
  ringPoint,
  SCHOOL_RING,
} from "./team-forming-layout";

// Hình minh họa ở hero của khách: logo 9 trường xếp thành vòng. Mở đầu, ba trường bay vào giữa thành
// một đội; sau đó mỗi lượt ghép ngẫu nhiên 1 đến 5 trường. Hình chỉ trang trí (aria-hidden); nút tạm
// dừng nằm ngoài hình. Giảm chuyển động: giữ nhóm đầu, không đổi lượt.

const ROUND_MS = 3200;
const FIRST_ROUND_MS = 3600;

export function TeamForming() {
  const [group, setGroup] = useState<readonly number[]>(FIRST_GROUP);
  const [round, setRound] = useState(0);
  const [paused, setPaused] = useState(false);
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMotion(!query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (!motion || paused) return;
    const timer = setTimeout(
      () => {
        // Thẻ trình duyệt đang ẩn: không đổi nhóm, chỉ hẹn lượt sau.
        if (document.visibilityState !== "hidden") setGroup((previous) => pickGroup(previous));
        setRound((r) => r + 1);
      },
      round === 0 ? FIRST_ROUND_MS : ROUND_MS,
    );
    return () => clearTimeout(timer);
  }, [motion, paused, round]);

  const points = layout(group);
  const codes = SCHOOL_RING.filter((_, i) => group.includes(i)).map(([code]) => code);
  const label = paused ? "Chạy tiếp hình minh họa" : "Tạm dừng hình minh họa";

  return (
    <div className={styles.stage} data-paused={paused}>
      <div aria-hidden="true" className={styles.scene}>
        <span className={styles.ring} />
        <span className={`${styles.ring} ${styles.ringInner}`} />
        <span key={`pulse-${round}`} className={styles.pulse} data-later={round > 0 || undefined} />
        {SCHOOL_RING.map(([code, color], index) => {
          const [x, y] = points[index]!;
          const [ox, oy] = ringPoint(index);
          return (
            <span
              key={code}
              className={styles.chip}
              data-joined={group.includes(index)}
              data-intro={(round === 0 && FIRST_GROUP.includes(index)) || undefined}
              style={
                {
                  left: `${x}cqi`,
                  top: `${y}cqi`,
                  borderColor: color,
                  "--dx": `${Math.round((ox - x) * 10) / 10}cqi`,
                  "--dy": `${Math.round((oy - y) * 10) / 10}cqi`,
                  "--delay": `${index * 60}ms`,
                } as CSSProperties
              }
            >
              <Image src={`/schools/${code.toLowerCase()}.png`} alt="" width={48} height={48} />
            </span>
          );
        })}
        <span key={`team-${round}`} className={styles.team} data-later={round > 0 || undefined}>
          <span className={styles.teamTitle}>{groupTitle(codes.length)}</span>
          <span className={styles.teamMeta}>{codes.join(" · ")}</span>
          <span className={styles.badge}>{codes.length} trường</span>
        </span>
      </div>
      {motion && (
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          aria-pressed={paused}
          aria-label={label}
          title={label}
          className={`${styles.pause} inline-flex size-11 items-center justify-center rounded-full border border-border-control bg-surface text-text shadow-sm hover:border-primary hover:text-primary`}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
            {paused ? <path d="M7 5v14l12-7z" /> : <path d="M7 5h4v14H7zm6 0h4v14h-4z" />}
          </svg>
        </button>
      )}
    </div>
  );
}
