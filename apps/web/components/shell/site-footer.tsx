import Link, { type LinkProps } from "next/link";

import { BrandMark, OrganizationLogos } from "./brand-logo";

interface Props {
  /** Khách mới thấy liên kết Đăng nhập; người đã đăng nhập dùng menu tài khoản. */
  readonly isGuest: boolean;
  /** Đổi đường dẫn khi khung chạy trong bản xem trước /design-system/shell. */
  readonly href: (url: string) => LinkProps<string>["href"];
}

interface FooterLink {
  readonly url: string;
  readonly label: string;
}

const EXPLORE: readonly FooterLink[] = [
  { url: "/", label: "Trang chủ" },
  { url: "/competitions", label: "Cuộc thi" },
  { url: "/feed", label: "Bảng tin" },
];
const LOGIN: FooterLink = { url: "/login", label: "Đăng nhập" };
const PRIVACY: FooterLink = { url: "/privacy", label: "Chính sách dữ liệu cá nhân" };

// Thông tin liên hệ của Đại học Đà Nẵng, theo chân trang www.udn.vn.
const CONTACT = {
  address: "41 Lê Duẩn, Phường Hải Châu, Thành phố Đà Nẵng",
  phone: "(84-236) 3822041",
  phoneUrl: "tel:+842363822041",
  email: "vanphong.dhdn@ac.udn.vn",
} as const;
const CONTACT_LINK =
  "inline-flex min-h-touch items-center font-medium text-white underline-offset-4 hover:underline";

function FooterNav({
  label,
  links,
  href,
}: {
  readonly label: string;
  readonly links: readonly FooterLink[];
  readonly href: Props["href"];
}) {
  return (
    <nav aria-label={label}>
      <h2 className="text-sm font-semibold text-accent">{label}</h2>
      <ul className="mt-2">
        {links.map((link) => (
          <li key={link.url}>
            <Link
              href={href(link.url)}
              prefetch={false}
              className="inline-flex min-h-touch items-center text-sm text-slate-300 underline-offset-4 hover:text-white hover:underline"
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// Chân trang chung: là lối duy nhất tới /privacy cho khách chưa đăng nhập. Nền tối nên vòng focus
// đổi sang trắng, và logo đơn vị nằm trên thẻ trắng để giữ đúng màu.
export function SiteFooter({ isGuest, href }: Props) {
  return (
    <footer
      data-site-footer
      className="border-t-4 border-accent bg-cta text-slate-300 [--color-focus:#ffffff] md:mt-10"
    >
      <div className="mx-auto grid max-w-[1232px] 2xl:max-w-[1392px] grid-cols-2 gap-x-6 gap-y-8 px-4 pt-8 pb-6 md:grid-cols-[minmax(0,1fr)_auto_auto] md:gap-x-16 lg:gap-x-24">
        <div className="max-md:col-span-2">
          <OrganizationLogos
            className="w-fit gap-3 rounded-lg bg-white px-3 py-2"
            imageClassName="size-10 sm:size-12"
          />
          <p className="mt-4 text-xl font-semibold tracking-tight text-white">
            Tuổi trẻ Đại học Đà Nẵng
          </p>
          <p className="mt-2 max-w-md text-sm text-pretty">
            Hệ sinh thái Đổi mới Sáng tạo &amp; Nghiên cứu Liên trường Đại học Đà Nẵng.
          </p>
          <address className="mt-4 text-sm not-italic">
            <p>Địa chỉ: {CONTACT.address}</p>
            <div className="flex flex-wrap gap-x-6">
              <p>
                Điện thoại:{" "}
                <a className={CONTACT_LINK} href={CONTACT.phoneUrl}>
                  {CONTACT.phone}
                </a>
              </p>
              <p>
                Email:{" "}
                <a className={CONTACT_LINK} href={`mailto:${CONTACT.email}`}>
                  {CONTACT.email}
                </a>
              </p>
            </div>
          </address>
        </div>
        <FooterNav label="Khám phá" links={EXPLORE} href={href} />
        <FooterNav
          label="Tài khoản và dữ liệu"
          links={isGuest ? [LOGIN, PRIVACY] : [PRIVACY]}
          href={href}
        />
      </div>
      <div className="border-t border-white/15">
        {/* Dồn sang trái: góc phải dưới là chỗ Mèo Nâu đứng. */}
        <div className="mx-auto flex max-w-[1232px] 2xl:max-w-[1392px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-4 text-xs">
          <p>© Đại học Đà Nẵng</p>
          <p className="flex items-center gap-2">
            <BrandMark className="size-6 shrink-0" />
            Nền tảng UD_NEXUS
          </p>
        </div>
      </div>
    </footer>
  );
}
