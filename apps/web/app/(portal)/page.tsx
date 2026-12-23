import type { Metadata } from "next";
import Image from "next/image";
import { redirect } from "next/navigation";
import { GuestFaq, GuestFinalCta, GuestJourney } from "@/components/shell/guest-landing";
import { GuestFeatures, GuestMoreFeatures } from "@/components/shell/guest-features";
import { GuestFrame } from "@/components/shell/guest-frame";
import { GuestHero } from "@/components/shell/guest-hero";
import { defaultHomePath } from "@/components/shell/navigation";
import { LandingStats } from "@/components/shell/landing-stats";
import { RecentResults } from "@/components/shell/recent-results";
import { RolePicker } from "@/components/shell/role-picker";
import { OpenCompetitionsMarquee } from "@/components/shell/open-competitions-marquee";
import { UD_SCHOOLS } from "@/lib/schools";
import { publicPageMetadata } from "@/lib/seo";
import { getViewer } from "@/lib/shell/current";

const SCHOOL_LOGO_SIZE = 40;

const SHARE_TITLE = "UD_NEXUS – Tìm đồng đội cho ý tưởng của bạn";
const SHARE_DESCRIPTION =
  "Nền tảng hỗ trợ lập đội (cùng trường hoặc liên trường), nộp bài và xem kết quả các cuộc thi đổi mới sáng tạo của Đại học Đà Nẵng.";
/** Ảnh và mô tả khi dán link trang chủ vào Zalo, Facebook, Messenger. */
export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/",
    shareTitle: SHARE_TITLE,
    description: SHARE_DESCRIPTION,
  });
}

// Khách chưa đăng nhập: trang giới thiệu chia thành sáu khung, mỗi khung vừa một màn hình máy tính để
// chụp ảnh cho báo cáo và truyền thông. Số liệu và kết quả có khung riêng, ẩn cả khung khi chưa có dữ liệu.
export default async function HomePage() {
  const viewer = await getViewer();
  if (viewer !== null) redirect(defaultHomePath(viewer));
  return (
    <>
      <GuestFrame tone="hero">
        <GuestHero />
      </GuestFrame>
      <GuestFrame tone="surface">
        <OpenCompetitionsMarquee />
        <SchoolStrip />
      </GuestFrame>
      <GuestFrame>
        <GuestFeatures />
      </GuestFrame>
      <GuestFrame tone="surface">
        <GuestMoreFeatures />
      </GuestFrame>
      <GuestFrame>
        <LandingStats />
        <RecentResults />
      </GuestFrame>
      <GuestFrame>
        <GuestJourney />
        <RolePicker />
      </GuestFrame>
      <GuestFrame tone="surface">
        <GuestFaq />
        <GuestFinalCta />
      </GuestFrame>
    </>
  );
}

function SchoolStrip() {
  return (
    <section aria-labelledby="chin-truong" className="mt-12">
      <p className="text-sm font-semibold text-primary">
        Hệ sinh thái Đổi mới Sáng tạo &amp; Nghiên cứu Đại học Đà Nẵng
      </p>
      <h2 id="chin-truong" className="mt-1 text-2xl md:text-3xl">
        9 trường, một sân chơi chung
      </h2>
      <p className="mt-2 max-w-2xl text-muted">
        Nền tảng hỗ trợ lập đội cùng trường hoặc kết nối thêm đồng đội từ trường khác — không bắt
        buộc liên trường, tùy thể lệ từng cuộc thi.
      </p>
      <ul className="mt-5 grid grid-cols-3 gap-x-2 gap-y-4 rounded-2xl border border-border bg-surface px-3 py-5 shadow-sm lg:grid-cols-9">
        {UD_SCHOOLS.map(([code, name, color]) => (
          <li key={code} className="flex min-w-0 flex-col items-center text-center">
            <span
              className="grid size-16 place-items-center rounded-full border-[3px] bg-white"
              style={{ borderColor: color }}
            >
              <Image
                src={`/schools/${code.toLowerCase()}.png`}
                alt=""
                width={SCHOOL_LOGO_SIZE}
                height={SCHOOL_LOGO_SIZE}
              />
            </span>
            <span className="mt-2 font-mono text-sm font-semibold text-text">{code}</span>
            <span className="text-xs text-balance text-muted max-sm:sr-only">{name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
