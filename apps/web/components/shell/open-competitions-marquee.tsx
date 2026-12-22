"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type CSSProperties } from "react";

import {
  COMPETITION_TEMPLATE_LABELS,
  type CompetitionCardItem,
} from "@/components/competitions/portal-model";
import { DEADLINE_WARNING_SECONDS } from "@/components/ui/countdown";
import { schoolVisual } from "@/lib/schools";

import styles from "./open-competitions-marquee.module.css";
import { useOpenCompetitions } from "./open-competitions";

// Dải cuộc thi đang mở ngay dưới hero của khách: mỗi thẻ là một cuộc thi thật từ API-16 (trường tổ
// chức, tên, lĩnh vực hoặc loại cuộc thi, số ngày còn lại để đăng ký), bấm vào mở trang cuộc thi. Từ 4 cuộc thi trở
// lên thì chạy ngang; ít hơn thì đứng yên.

const MOVING_FROM = 4;
const DAY = 86_400_000;

const SESSION_FORMAT = new Intl.DateTimeFormat("vi-VN", {
  timeZone: "Asia/Ho_Chi_Minh",
  hour: "2-digit",
  minute: "2-digit",
  day: "2-digit",
  month: "2-digit",
  hour12: false,
});

/** "20:00 22/12" theo giờ Việt Nam, cho phiên ghép đội kế tiếp; `null` khi chưa có lịch. */
export function formatDropSession(iso: string | null): string | null {
  if (iso === null) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const parts = Object.fromEntries(
    SESSION_FORMAT.formatToParts(new Date(ms)).map((part) => [part.type, part.value]),
  );
  return `${parts.hour}:${parts.minute} ${parts.day}/${parts.month}`;
}

/** "Còn 5 ngày", "Còn dưới 1 ngày"; `soon` khi dưới 72 giờ (design-system.md §6). */
export function registrationLeft(deadline: string, nowMs: number): { text: string; soon: boolean } {
  const left = Date.parse(deadline) - nowMs;
  const days = Math.floor(left / DAY);
  return {
    text: days < 1 ? "Còn dưới 1 ngày" : `Còn ${days} ngày`,
    soon: left < DEADLINE_WARNING_SECONDS * 1000,
  };
}

function Card({
  item,
  now,
  hidden,
}: {
  readonly item: CompetitionCardItem;
  readonly now: number;
  readonly hidden?: boolean;
}) {
  const left = registrationLeft(item.registrationDeadline, now);
  const session = formatDropSession(item.nextDropSessionAt);
  const { university, name: unitName } = item.organizerUnit;
  const school = schoolVisual(university.code);
  return (
    <li>
      <Link
        href={{ pathname: `/competitions/${item.slug}` }}
        prefetch={false}
        tabIndex={hidden ? -1 : undefined}
        onFocus={(event) => {
          const link = event.currentTarget;
          if (!hidden && link.matches(":focus-visible")) {
            link.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
          }
        }}
        className={styles.card}
        style={{ "--school": school.color } as CSSProperties}
      >
        <span className={styles.organizer}>
          {school.logoSrc !== null && (
            <Image src={school.logoSrc} alt="" width={28} height={28} className="shrink-0" />
          )}
          <span className="shrink-0 font-mono text-xs font-semibold text-text">
            {university.code}
          </span>
          <span className="truncate">{unitName}</span>
        </span>
        <span className={styles.title}>{item.title}</span>
        <span className={styles.meta}>
          <span className={styles.tag}>
            {item.field ?? COMPETITION_TEMPLATE_LABELS[item.template]}
          </span>
          <span className={styles.left} data-soon={left.soon}>
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <circle cx="10" cy="10" r="7.5" />
              <path d="M10 6v4l2.5 2" />
            </svg>
            {left.text}
          </span>
        </span>
        {session && (
          <span className={styles.session}>
            <svg
              aria-hidden="true"
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinejoin="round"
            >
              <path d="M4 4h16v13H9l-5 4zM8 9h8m-8 4h5" />
            </svg>
            Phiên ghép đội tiếp theo {session}
          </span>
        )}
      </Link>
    </li>
  );
}

export function OpenCompetitionsMarquee() {
  const state = useOpenCompetitions();
  const [paused, setPaused] = useState(false);
  const items = state?.kind === "ready" ? state.items : [];
  const now = state?.kind === "ready" ? Date.parse(state.serverTime) : 0;
  const moving = items.length >= MOVING_FROM;
  const label = paused ? "Chạy tiếp dải cuộc thi" : "Tạm dừng dải cuộc thi";

  return (
    <section aria-labelledby="dang-mo-dang-ky" className={styles.marquee} data-paused={paused}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <h2 id="dang-mo-dang-ky" className="text-lg font-semibold">
          Cuộc thi đang mở đăng ký
        </h2>
        <div className="flex items-center gap-2">
          <Link
            href="/competitions"
            prefetch={false}
            className="inline-flex min-h-touch items-center px-2 font-medium text-primary underline-offset-4 hover:underline"
          >
            Xem tất cả →
          </Link>
          {moving && (
            <button
              type="button"
              onClick={() => setPaused(!paused)}
              aria-pressed={paused}
              aria-label={label}
              title={label}
              className={`${styles.toggle} inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-border-control bg-surface text-text shadow-sm hover:border-primary hover:text-primary`}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                {paused ? <path d="M7 5v14l12-7z" /> : <path d="M7 5h4v14H7zm6 0h4v14h-4z" />}
              </svg>
            </button>
          )}
        </div>
      </div>

      {state === null && (
        <div className={styles.row} aria-busy="true">
          <span className="sr-only">Đang tải cuộc thi đang mở</span>
          <ul className={styles.group} aria-hidden="true">
            {[0, 1, 2].map((i) => (
              <li
                key={i}
                className={`${styles.card} motion-safe:animate-pulse bg-surface-sunken`}
              />
            ))}
          </ul>
        </div>
      )}
      {state?.kind === "error" && (
        <p className="text-muted">
          Chưa tải được danh sách lúc này. Bạn vẫn có thể mở cổng cuộc thi để xem.
        </p>
      )}
      {state?.kind === "ready" && items.length === 0 && (
        <p className="rounded-2xl border border-dashed border-border-control bg-surface px-5 py-4 text-muted">
          Chưa có cuộc thi nào đang mở đăng ký. Cuộc thi mới sẽ hiện ở đây ngay khi ban tổ chức công
          bố; bạn có thể đăng nhập và xác minh sinh viên trước để đăng ký nhanh hơn.
        </p>
      )}
      {items.length > 0 && (
        <div
          className={styles.row}
          style={{ "--speed": `${Math.max(30, items.length * 9)}s` } as CSSProperties}
        >
          {moving ? (
            <div className={styles.track}>
              <ul className={styles.group}>
                {items.map((item) => (
                  <Card key={item.id} item={item} now={now} />
                ))}
              </ul>
              <ul className={`${styles.group} ${styles.copy}`} aria-hidden="true">
                {items.map((item) => (
                  <Card key={item.id} item={item} now={now} hidden />
                ))}
              </ul>
            </div>
          ) : (
            <ul className={`${styles.group} ${styles.static}`}>
              {items.map((item) => (
                <Card key={item.id} item={item} now={now} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
