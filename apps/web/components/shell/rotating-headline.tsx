"use client";

import { useState } from "react";
import styles from "./rotating-headline.module.css";

const phrases = [
  ["đồng đội", "#0155AE"],
  ["cuộc thi", "#C2410C"],
  ["cố vấn", "#047857"],
  ["góp ý", "#BE185D"],
  ["góc nhìn mới", "#0E7490"],
] as const;

export function RotatingHeadline({ size = "md" }: { readonly size?: "md" | "lg" }) {
  const [paused, setPaused] = useState(false);
  const label = paused ? "Tiếp tục đổi chữ" : "Tạm dừng đổi chữ";

  return (
    <div className={styles.heading} data-size={size}>
      <h1 className="tracking-tight" aria-label="UD_NEXUS – Tìm đồng đội cho ý tưởng của bạn">
        Tìm{" "}
        <span className={styles.words} data-paused={paused}>
          {phrases.map(([word, color], index) => (
            <span
              aria-hidden="true"
              key={word}
              style={{ color, animationDelay: `${index * 2500 - 200}ms` }}
            >
              {word}
            </span>
          ))}
          <button
            type="button"
            className={styles.toggle}
            onClick={() => setPaused(!paused)}
            aria-label={label}
            title={label}
          />
        </span>
        <span className="block">cho ý tưởng của bạn</span>
      </h1>
    </div>
  );
}
