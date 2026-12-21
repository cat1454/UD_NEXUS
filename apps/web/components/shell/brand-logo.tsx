import styles from "./brand-logo.module.css";

// Logo vẽ trực tiếp bằng SVG: hiện ngay cùng HTML, không chờ tải
// ảnh nền như bản cũ. Màu 9 nan theo 9 trường thành viên, giống public/ud-nexus.svg.
const SPOKES = [
  "#e8573c",
  "#f08a24",
  "#f4b23a",
  "#9bc53d",
  "#1aa37a",
  "#1b9aaa",
  "#4a4fd8",
  "#7b4bd8",
  "#d64593",
] as const;

export function BrandMark({ className }: { readonly className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 300 300" className={className} focusable="false">
      <circle
        className={styles.ringA}
        cx="150"
        cy="150"
        r="128"
        fill="none"
        stroke="#4a4fd8"
        strokeWidth="7"
        strokeDasharray="10 14"
        opacity=".45"
      />
      <circle
        className={styles.ringB}
        cx="150"
        cy="150"
        r="58"
        fill="none"
        stroke="#e8573c"
        strokeWidth="6"
        strokeDasharray="8 12"
        opacity=".55"
      />
      <g strokeWidth="9" strokeLinecap="round">
        {SPOKES.map((color, index) => (
          <g key={color} transform={`rotate(${index * 40} 150 150)`}>
            <path
              className={styles.link}
              d="M150 50V130"
              stroke={color}
              style={{ animationDelay: `${index * 180}ms` }}
            />
            <circle cx="150" cy="50" r="16" fill={color} />
          </g>
        ))}
      </g>
      <g className={styles.spark}>
        <path
          d="M150 118 L158 142 L182 150 L158 158 L150 182 L142 158 L118 150 L142 142 Z"
          fill="#f4b23a"
        />
        <circle cx="150" cy="150" r="8" fill="#ffffff" />
      </g>
      <g className={styles.orbit}>
        <circle cx="150" cy="108" r="9" fill="#e8573c" />
        <circle cx="186.4" cy="171" r="9" fill="#4a4fd8" />
        <circle cx="113.6" cy="171" r="9" fill="#1aa37a" />
      </g>
    </svg>
  );
}

export function BrandLogo({ compact = false }: { readonly compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <BrandMark className="size-9 shrink-0 sm:size-10" />
      <span
        className={`text-lg font-semibold tracking-tight text-text sm:text-xl ${compact ? "max-sm:sr-only" : ""}`}
      >
        UD<span className={`${styles.cursor} text-[#c2410c]`}>_</span>NEXUS
      </span>
    </span>
  );
}
