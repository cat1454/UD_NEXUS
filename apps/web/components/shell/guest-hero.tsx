import Link from "next/link";

import { actionStyles } from "@/components/ui/action-styles";

import { BrandWordmark } from "./brand-logo";
import styles from "./guest-hero.module.css";
import { RotatingHeadline } from "./rotating-headline";
import { SymbolIcon } from "./symbol-icon";
import { TeamForming } from "./team-forming";

// Trên điện thoại nút trải hết chiều ngang và cao 52px cho dễ bấm.
const ACTION = "max-sm:w-full max-sm:min-h-[52px]";

/**
 * Màn hình đầu cho khách chưa đăng nhập: trong vài giây đầu, chín trường hiện thành vòng, ba sinh viên
 * ở ba trường bay vào giữa và thành một đội liên trường, đúng điều UD_NEXUS làm.
 */
export function GuestHero() {
  return (
    <section
      aria-label="Giới thiệu UD_NEXUS"
      className={`${styles.hero} grid items-center gap-6 overflow-hidden rounded-2xl px-5 pt-6 pb-8 sm:px-10 sm:pt-8 sm:pb-12 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:gap-4 lg:py-8 xl:px-14`}
    >
      <div>
        <p className="mb-3">
          <BrandWordmark className="text-3xl sm:text-4xl lg:text-5xl" />
        </p>
        <p
          className={`${styles.eyebrow} inline-flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold`}
        >
          <svg
            aria-hidden="true"
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
            strokeLinejoin="round"
          >
            <path d="M1 9l11-5 11 5-11 5zM5 11v6q7 5 14 0v-6m3-2v8" />
          </svg>
          Đại học Đà Nẵng
        </p>
        <div className={styles.headline}>
          <RotatingHeadline size="lg" />
        </div>
        <p className="mt-4 max-w-lg text-base text-pretty text-muted sm:text-lg">
          Nền tảng hỗ trợ tổ chức cuộc thi, lập đội cùng trường hoặc kết nối sinh viên trường khác
          qua phiên trò chuyện ẩn danh 12 phút — không bắt buộc liên trường.
        </p>
        {/* Khoảng trống trên nút đủ cho Mèo Nâu đậu (xem mascot-position.ts). */}
        <div className={`${styles.actions} flex flex-col gap-3 sm:flex-row sm:flex-wrap`}>
          <Link
            data-perch="action"
            className={`${actionStyles("cta")} ${ACTION}`}
            prefetch={false}
            href={{ pathname: "/competitions" }}
          >
            <SymbolIcon name="trophy" /> Khám phá cuộc thi
          </Link>
          <Link
            data-perch="action"
            className={`${actionStyles("secondary")} ${ACTION}`}
            prefetch={false}
            href={{ pathname: "/login" }}
          >
            <SymbolIcon name="login" /> Bắt đầu hành trình của bạn
          </Link>
        </div>
        <p className="mt-3 text-sm text-muted">
          Email trường Đại học Đà Nẵng được cấp huy hiệu xác thực ngay, không cần mật khẩu mới.
        </p>
      </div>
      <TeamForming />
    </section>
  );
}
