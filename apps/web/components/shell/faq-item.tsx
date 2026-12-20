"use client";

import { type ReactNode, useId, useState } from "react";

import styles from "./guest-landing.module.css";

/**
 * Một câu hỏi thường gặp, mở và đóng bằng nút (mẫu disclosure của WAI-ARIA). Không dùng
 * `<details>`: trên khung, `<summary>` dành cho bộ chuyển không gian làm việc của thành viên.
 */
export function FaqItem({ question, answer }: { question: string; answer: ReactNode }) {
  const [open, setOpen] = useState(false);
  const panel = useId();
  return (
    <div className={styles.faq} data-open={open}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-touch w-full cursor-pointer items-center justify-between gap-4 px-5 py-4 text-left font-medium hover:text-primary"
      >
        {question}
        <span
          aria-hidden="true"
          className={`${styles.sign} inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-lg leading-none text-primary`}
        >
          +
        </span>
      </button>
      <p id={panel} hidden={!open} className="px-5 pb-5 text-muted">
        {answer}
      </p>
    </div>
  );
}
