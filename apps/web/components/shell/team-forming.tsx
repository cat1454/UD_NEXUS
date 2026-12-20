"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";

import { NetworkBackground } from "./network-background";
import styles from "./guest-hero.module.css";
import {
  describeTeam,
  FIRST_TEAM,
  memberPoints,
  orbitTurn,
  pickTeam,
  ringPoint,
  SCHOOL_RING,
  teamSchools,
} from "./team-forming-layout";

// Hình minh họa ở hero của khách: logo 9 trường xếp thành vòng. Mỗi lượt, 1 đến 5 thành viên (mỗi
// người mang logo trường mình, có thể nhiều người cùng một trường) bay từ trường ra giữa và thành
// một đội. Vòng trường xoay chậm (logo vẫn đứng thẳng) để khỏi lẫn với đội ở giữa. Hình chỉ trang trí (aria-hidden); nút tạm dừng nằm ngoài hình. Giảm chuyển động: giữ đội
// đầu, không đổi lượt.

const ROUND_MS = 3400;
const FIRST_ROUND_MS = 3600;

const logo = (index: number) => `/schools/${SCHOOL_RING[index]![0].toLowerCase()}.png`;

export function TeamForming() {
  const [team, setTeam] = useState<readonly number[]>(FIRST_TEAM);
  // Góc vòng trường lúc ghép đội, để thành viên bay ra từ chỗ trường đang đứng.
  const [turn, setTurn] = useState(0);
  const orbit = useRef<HTMLDivElement>(null);
  const [round, setRound] = useState(0);
  const [paused, setPaused] = useState(false);
  const [motion, setMotion] = useState(false);

  useEffect(() => {
    const query = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setMotion(!query.matches && !document.hidden);
    sync();
    query.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      query.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  useEffect(() => {
    if (!motion || paused) return;
    const timer = setTimeout(
      () => {
        const spin = orbit.current?.getAnimations()[0]?.currentTime;
        setTurn(orbitTurn(typeof spin === "number" ? spin : Number.NaN));
        setTeam((previous) => pickTeam(previous));
        setRound((r) => r + 1);
      },
      round === 0 ? FIRST_ROUND_MS : ROUND_MS,
    );
    return () => clearTimeout(timer);
  }, [motion, paused, round]);

  const slots = memberPoints(team.length);
  const schools = teamSchools(team);
  const { title, status } = describeTeam(team);
  const label = paused ? "Chạy tiếp hình minh họa và nền" : "Tạm dừng hình minh họa và nền";

  return (
    <>
      <NetworkBackground paused={paused} />
      <div className={styles.stage} data-paused={paused || !motion}>
        <div aria-hidden="true" className={styles.scene}>
          <span className={styles.ring} />
          <span className={`${styles.ring} ${styles.ringInner}`} />
          <span
            key={`pulse-${round}`}
            className={styles.pulse}
            data-later={round > 0 || undefined}
          />
          <div ref={orbit} className={styles.orbit}>
            {SCHOOL_RING.map(([code, color], index) => {
              const [x, y] = ringPoint(index);
              return (
                <span
                  key={code}
                  className={styles.school}
                  data-active={schools.includes(index)}
                  style={
                    {
                      left: `${x}cqi`,
                      top: `${y}cqi`,
                      borderColor: color,
                      "--delay": `${index * 60}ms`,
                    } as CSSProperties
                  }
                >
                  <Image src={logo(index)} alt="" width={48} height={48} />
                </span>
              );
            })}
          </div>
          {team.map((school, i) => {
            const [x, y] = slots[i]!;
            const [ox, oy] = ringPoint(school, turn);
            return (
              <span
                key={`${round}-${i}`}
                className={styles.member}
                data-later={round > 0 || undefined}
                style={
                  {
                    left: `${x}cqi`,
                    top: `${y}cqi`,
                    borderColor: SCHOOL_RING[school]![1],
                    "--dx": `${Math.round((ox - x) * 10) / 10}cqi`,
                    "--dy": `${Math.round((oy - y) * 10) / 10}cqi`,
                    "--order": i,
                  } as CSSProperties
                }
              >
                <Image src={logo(school)} alt="" width={48} height={48} />
              </span>
            );
          })}
          <span key={`team-${round}`} className={styles.team} data-later={round > 0 || undefined}>
            <span className={styles.teamTitle}>{title}</span>
            <span className={styles.teamLogos}>
              {schools.map((school) => (
                <Image key={school} src={logo(school)} alt="" width={28} height={28} />
              ))}
            </span>
            <span className={styles.badge}>{status}</span>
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
    </>
  );
}
