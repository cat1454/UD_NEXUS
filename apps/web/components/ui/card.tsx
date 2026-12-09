// Thẻ (design-system.md §6): nền trắng, bo 8 px, đổ bóng sm. `href` biến cả thẻ thành một liên kết
// (thẻ cuộc thi); nút bên trong, nếu có, phải tách vùng bấm nên không dùng `href` cùng nút.
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { cx } from "./cx";

export interface CardProps {
  readonly title: ReactNode;
  /** Cấp tiêu đề theo vị trí trong trang (mặc định h3). */
  readonly headingLevel?: 2 | 3 | 4;
  readonly description?: ReactNode;
  readonly href?: Route;
  readonly footer?: ReactNode;
  readonly children?: ReactNode;
  readonly className?: string;
}

export function Card({
  title,
  headingLevel = 3,
  description,
  href,
  footer,
  children,
  className,
}: CardProps) {
  const Heading = `h${headingLevel}` as const;
  const heading =
    href === undefined ? (
      title
    ) : (
      // Liên kết phủ cả thẻ bằng ::after để toàn bộ thẻ bấm được mà trình đọc màn hình chỉ đọc tiêu đề.
      <Link
        href={href}
        className="inline-flex min-h-target items-center text-text no-underline after:absolute after:inset-0 after:rounded-md hover:text-primary"
      >
        {title}
      </Link>
    );
  return (
    <article
      className={cx(
        "relative flex flex-col gap-3 rounded-md border border-border bg-surface p-4 shadow-sm",
        href !== undefined && "hover:shadow-md",
        className,
      )}
    >
      <Heading className="text-lg">{heading}</Heading>
      {description !== undefined && <p className="text-muted">{description}</p>}
      {children}
      {footer !== undefined && (
        <div className="mt-auto border-t border-border pt-3 text-sm text-muted">{footer}</div>
      )}
    </article>
  );
}
