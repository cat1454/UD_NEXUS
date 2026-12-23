import Image from "next/image";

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

/** Chữ UD_NEXUS có dấu gạch dưới nháy; cỡ chữ do nơi dùng quyết định. */
export function BrandWordmark({ className = "" }: { readonly className?: string }) {
  return (
    <span translate="no" className={`font-semibold tracking-tight text-text ${className}`}>
      UD<span className={`${styles.cursor} text-[#c2410c]`}>_</span>NEXUS
    </span>
  );
}

// Thứ tự theo quy tắc ghép logo: Đại học Đà Nẵng (cấp cao nhất) đứng đầu bên trái, rồi Đoàn, Hội.
const ORGANIZATION_LOGOS = [
  "/brand/dai-hoc-da-nang.png",
  "/brand/doan-thanh-nien.png",
  "/brand/hoi-sinh-vien.png",
] as const;

/** Ba logo đơn vị; tên đơn vị luôn đứng cạnh dưới dạng chữ nên ảnh để alt rỗng. */
export function OrganizationLogos({
  className,
  imageClassName,
  eager = false,
}: {
  readonly className: string;
  readonly imageClassName: string;
  readonly eager?: boolean;
}) {
  return (
    <span className={`flex shrink-0 items-center ${className}`}>
      {ORGANIZATION_LOGOS.map((src) => (
        <Image
          key={src}
          src={src}
          alt=""
          width={48}
          height={48}
          loading={eager ? "eager" : "lazy"}
          className={`object-contain ${imageClassName}`}
        />
      ))}
    </span>
  );
}

interface BrandLogoProps {
  /**
   * Đã đăng nhập: thanh trên nhiều nút nên thu nhỏ logo, tên xếp hai dòng và chỉ hiện từ xl;
   * điện thoại chỉ còn logo Đại học Đà Nẵng để nút đổi không gian nằm cùng hàng.
   */
  readonly dense?: boolean;
}

/**
 * Thương hiệu trên thanh đầu trang. Điện thoại xếp tên thành hai dòng, dưới 375 px chỉ còn logo để
 * nút Đăng nhập nằm cùng hàng. Khi ẩn, tên vẫn đọc được bằng trình đọc màn hình.
 */
export function BrandLogo({ dense = false }: BrandLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2 ${dense ? "" : "sm:gap-4"}`}>
      <OrganizationLogos
        eager
        className={`gap-1.5 ${dense ? "" : "sm:gap-3"}`}
        imageClassName={`${dense ? "size-8 max-sm:not-first:hidden" : "size-7 sm:size-10"}`}
      />
      <span
        className={`text-xs leading-tight font-semibold tracking-tight text-text ${dense ? "max-xl:sr-only" : "max-[374px]:sr-only sm:text-lg"}`}
      >
        Tuổi trẻ <span className={dense ? "block" : "max-sm:block"}>Đại học Đà Nẵng</span>
      </span>
    </span>
  );
}
