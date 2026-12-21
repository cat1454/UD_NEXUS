import { readOrigin } from "@ud-nexus/core";
import type { Metadata, Route } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import {
  GuestFaq,
  GuestFeatures,
  GuestFinalCta,
  GuestJourney,
} from "@/components/shell/guest-landing";
import { GuestHero } from "@/components/shell/guest-hero";
import { defaultHomePath } from "@/components/shell/navigation";
import { LandingStats } from "@/components/shell/landing-stats";
import { RecentResults } from "@/components/shell/recent-results";
import { RolePicker } from "@/components/shell/role-picker";
import { OpenCompetitionsMarquee } from "@/components/shell/open-competitions-marquee";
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
  if (viewer !== null) redirect(defaultHomePath(viewer) as Route);
  return (
    <>
      <GuestHero />
      <OpenCompetitionsMarquee />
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

      <GuestSections />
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
