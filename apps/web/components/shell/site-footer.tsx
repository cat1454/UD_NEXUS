import Link, { type LinkProps } from "next/link";

import { BrandMark } from "./brand-logo";

interface Props {
  /** Khách mới thấy liên kết Đăng nhập; người đã đăng nhập dùng menu tài khoản. */
  readonly isGuest: boolean;
  /** Đổi đường dẫn khi khung chạy trong bản xem trước /design-system/shell. */
  readonly href: (url: string) => LinkProps<string>["href"];
}

const LINK =
  "inline-flex min-h-touch items-center text-sm text-muted underline-offset-4 hover:text-primary hover:underline";

// Chân trang chung: là lối duy nhất tới /privacy cho khách chưa đăng nhập.
export function SiteFooter({ isGuest, href }: Props) {
  return (
    <footer data-site-footer className="border-t border-border bg-surface md:mt-10">
      <div className="mx-auto grid max-w-[1232px] gap-6 px-4 py-8 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-12">
        <div className="flex max-w-sm items-start gap-3">
          <BrandMark className="size-8 shrink-0" />
          <p className="text-sm text-muted">
            Hệ sinh thái Đổi mới Sáng tạo &amp; Nghiên cứu Liên trường Đại học Đà Nẵng.
          </p>
        </div>
        <nav aria-label="Khám phá">
          <h2 className="text-sm font-semibold text-text">Khám phá</h2>
          <ul className="mt-1">
            <li>
              <Link className={LINK} href={href("/competitions")} prefetch={false}>
                Cuộc thi
              </Link>
            </li>
            {isGuest && (
              <li>
                <Link className={LINK} href={href("/")} prefetch={false}>
                  Trang chủ
                </Link>
              </li>
            )}
          </ul>
        </nav>
        <nav aria-label="Tài khoản và dữ liệu">
          <h2 className="text-sm font-semibold text-text">Tài khoản &amp; dữ liệu</h2>
          <ul className="mt-1">
            {isGuest && (
              <li>
                <Link className={LINK} href={href("/login")} prefetch={false}>
                  Đăng nhập
                </Link>
              </li>
            )}
            <li>
              <Link className={LINK} href={href("/privacy")} prefetch={false}>
                Chính sách dữ liệu cá nhân
              </Link>
            </li>
          </ul>
        </nav>
      </div>
      <p className="mx-auto max-w-[1232px] px-4 pb-6 text-xs text-muted">© Đại học Đà Nẵng</p>
    </footer>
  );
}
