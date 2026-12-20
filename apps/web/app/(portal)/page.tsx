import { readOrigin } from "@ud-nexus/core";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  GuestFaq,
  GuestFeatures,
  GuestFinalCta,
  GuestJourney,
} from "@/components/shell/guest-landing";
import { GuestHero } from "@/components/shell/guest-hero";
import { HomeOpenCompetitions } from "@/components/shell/home-open-competitions";
import { Mascot } from "@/components/shell/mascot";
import { RotatingHeadline } from "@/components/shell/rotating-headline";
import { LandingStats } from "@/components/shell/landing-stats";
import { RecentResults } from "@/components/shell/recent-results";
import { RolePicker } from "@/components/shell/role-picker";
import { RiverScene } from "@/components/shell/river-scene";
import { OpenCompetitionsMarquee } from "@/components/shell/open-competitions-marquee";
import { NetworkBackground } from "@/components/shell/network-background";
import { SymbolIcon } from "@/components/shell/symbol-icon";
import { actionStyles } from "@/components/ui/action-styles";
import { getViewer } from "@/lib/shell/current";

// Mã và tên theo dữ liệu trường trong packages/db/src/seed/email-domains-seed.json; màu theo 9 nan logo.
// Logo lấy từ trang chính thức của từng trường, lưu ở public/schools/<mã viết thường>.png (96×96).
const SCHOOL_LOGO_SIZE = 28;
const SCHOOLS = [
  ["DUT", "ĐH Bách khoa", "#e8573c"],
  ["DUE", "ĐH Kinh tế", "#f08a24"],
  ["VKU", "ĐH CNTT & TT Việt - Hàn", "#f4b23a"],
  ["UTE", "ĐH Sư phạm Kỹ thuật", "#9bc53d"],
  ["UED", "ĐH Sư phạm", "#1aa37a"],
  ["UFLS", "ĐH Ngoại ngữ", "#1b9aaa"],
  ["SMP", "ĐH Y - Dược", "#4a4fd8"],
  ["VNUK", "Viện NC & ĐT Việt - Anh", "#7b4bd8"],
  ["UDCK", "Phân hiệu tại Kon Tum", "#d64593"],
] as const;

const STEPS = [
  [
    "Đăng nhập bằng Google",
    "Dùng tài khoản Google bạn đang có. UD_NEXUS không nhận mật khẩu của bạn.",
  ],
  [
    "Xác minh sinh viên",
    "Email trường ĐHĐN nhận huy hiệu ngay. Email cá nhân xác minh một lần bằng mã OTP 6 số gửi về email trường.",
  ],
  [
    "Chọn cuộc thi và lập đội",
    "Đăng ký cùng đội của bạn, hoặc vào Phiên ghép đội lúc 20:00 để tìm đồng đội ở trường khác.",
  ],
] as const;

// Trên điện thoại nút trải hết chiều ngang và cao 52px cho dễ bấm.
const HERO_ACTION = "max-sm:w-full max-sm:min-h-[52px]";

const SHARE_TITLE = "UD_NEXUS – Tìm đồng đội cho ý tưởng của bạn";
const SHARE_DESCRIPTION =
  "Lập đội liên trường, nộp bài và xem kết quả các cuộc thi đổi mới sáng tạo của Đại học Đà Nẵng ở một nơi.";
const SHARE_IMAGE = {
  url: "/og/trang-chu.png",
  width: 1200,
  height: 630,
  alt: "UD_NEXUS: logo 9 trường Đại học Đà Nẵng ghép thành một đội liên trường",
};

/** Ảnh và mô tả khi dán link trang chủ vào Zalo, Facebook, Messenger. Địa chỉ gốc đọc lúc chạy. */
export function generateMetadata(): Metadata {
  let metadataBase: URL | undefined;
  try {
    metadataBase = new URL(readOrigin(process.env, "WEB_ORIGIN", "http://localhost:3000"));
  } catch {
    metadataBase = undefined;
  }
  return {
    metadataBase,
    description: SHARE_DESCRIPTION,
    openGraph: {
      type: "website",
      locale: "vi_VN",
      siteName: "UD_NEXUS",
      url: "/",
      title: SHARE_TITLE,
      description: SHARE_DESCRIPTION,
      images: [SHARE_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title: SHARE_TITLE,
      description: SHARE_DESCRIPTION,
      images: [SHARE_IMAGE.url],
    },
  };
}

export default async function HomePage() {
  const viewer = await getViewer();
  return (
    <>
      {viewer ? <MemberHero suspended={viewer.suspended} /> : <GuestHero />}
      {!viewer && <OpenCompetitionsMarquee />}
      {!viewer && <NetworkBackground />}
      {/* Trên điện thoại Mèo Nâu đứng ở góc dưới phải (cách mép 56px, rộng 48px): chừa lề hai bên
          để dòng này không nằm dưới mèo (trước đây mèo che chữ "ĐHĐN" ở khổ 500px). */}
      <p className="mx-auto mt-4 max-w-xl text-center text-balance text-sm text-muted max-md:px-12">
        Hệ sinh thái Đổi mới Sáng tạo &amp; Nghiên cứu Liên trường ĐHĐN
      </p>

      <section aria-labelledby="chin-truong" className="mt-12">
        <h2 id="chin-truong" className="text-xl md:text-2xl">
          9 trường, một sân chơi chung
        </h2>
        <p className="mt-2 max-w-2xl text-muted">
          Đội liên trường được ưu tiên ở nhiều cuộc thi. Tìm đồng đội ở trường khác ngay trên
          UD_NEXUS.
        </p>
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {SCHOOLS.map(([code, name, color]) => (
            <li
              key={code}
              className="flex min-h-touch items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2.5"
            >
              <span
                aria-hidden="true"
                className="h-8 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: color }}
              />
              <Image
                src={`/schools/${code.toLowerCase()}.png`}
                alt=""
                width={SCHOOL_LOGO_SIZE}
                height={SCHOOL_LOGO_SIZE}
                className="shrink-0"
              />
              <span className="min-w-0">
                <span className="block font-mono text-xs font-semibold text-text">{code}</span>
                <span className="block text-sm text-muted">{name}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {viewer ? <MemberSections /> : <GuestSections />}
      <Mascot />
    </>
  );
}

// Khách chưa đăng nhập: trang giới thiệu đầy đủ, kết thúc bằng lời mời đăng nhập.
function GuestSections() {
  return (
    <>
      <LandingStats />
      <GuestFeatures />
      <GuestJourney />
      <RecentResults />
      <RolePicker />
      <GuestFaq />
      <GuestFinalCta />
    </>
  );
}

// Người đã đăng nhập giữ trang chủ gọn như trước.
function MemberSections() {
  return (
    <>
      <section aria-labelledby="ba-buoc" className="mt-12">
        <h2 id="ba-buoc" className="text-xl md:text-2xl">
          Bắt đầu trong 3 bước
        </h2>
        <ol className="mt-5 grid gap-4 md:grid-cols-3">
          {STEPS.map(([title, body], index) => (
            <li key={title} className="rounded-lg border border-border bg-surface p-5">
              <span
                aria-hidden="true"
                className="inline-flex size-9 items-center justify-center rounded-full bg-primary-subtle font-semibold text-primary"
              >
                {index + 1}
              </span>
              <h3 className="mt-3 text-base font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <HomeOpenCompetitions isGuest={false} />
    </>
  );
}

// Người đã đăng nhập giữ hero cũ: tiêu đề đổi chữ, cảnh sông Hàn và lối tắt tới bảng tin.
function MemberHero({ suspended }: { readonly suspended: boolean }) {
  return (
    <section className="grid overflow-hidden rounded-2xl bg-hero lg:grid-cols-[52%_48%]">
      <div className="self-center px-5 pt-6 sm:px-10 sm:pt-10 lg:py-16 xl:px-14">
        <p className="flex items-center gap-2 text-sm font-semibold text-primary">
          <svg
            aria-hidden="true"
            width="22"
            height="22"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
            strokeLinejoin="round"
          >
            <path d="M1 9l11-5 11 5-11 5zM5 11v6q7 5 14 0v-6m3-2v8" />
          </svg>
          Đại học Đà Nẵng · 9 trường thành viên
        </p>
        <RotatingHeadline />
        <p className="mt-3 max-w-md text-base text-pretty text-muted sm:text-lg">
          Khám phá cuộc thi đổi mới sáng tạo của ĐHĐN và lập đội cùng sinh viên ở các trường khác.
        </p>
        {suspended ? (
          <Link
            data-perch="action"
            className={actionStyles("primary") + " mt-[52px] md:mt-[60px] " + HERO_ACTION}
            prefetch={false}
            href={{ pathname: "/login" }}
          >
            Xem trạng thái tài khoản
          </Link>
        ) : (
          <div className="mt-[52px] md:mt-[60px] flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <Link
              data-perch="action"
              className={actionStyles("cta") + " " + HERO_ACTION}
              prefetch={false}
              href={{ pathname: "/competitions" }}
            >
              <SymbolIcon name="trophy" /> Khám phá cuộc thi
            </Link>
            <Link
              data-perch="action"
              className={actionStyles("secondary") + " " + HERO_ACTION}
              prefetch={false}
              href={{ pathname: "/feed" }}
            >
              <SymbolIcon name="feed" /> Xem bảng tin
            </Link>
          </div>
        )}
      </div>
      <div className="mt-3 w-full max-w-lg self-end justify-self-end lg:max-w-none">
        <RiverScene />
      </div>
    </section>
  );
}
