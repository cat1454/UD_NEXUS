import type { Route } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { REACTION_LABELS, TAG_LABELS } from "@/components/feed/feed-model";

import styles from "./guest-landing.module.css";
import { paths } from "./navigation";

// Phần tính năng trên trang chủ khách: ba khối lớn có hình minh họa dựng bằng HTML theo đúng chữ và
// quy tắc của màn hình thật, và ba ý ngắn. Hình minh họa chỉ để trang trí nên ẩn với trình đọc màn
// hình; nội dung trong hình là ví dụ, không phải dữ liệu của ai. Điện thoại chỉ giữ hình phòng thảo
// luận để trang không quá dài.

// Bí danh theo mẫu "<con vật> <mảng>" của packages/core/src/drop/alias.ts.
const CHAT: readonly { alias: string; text: string; mine?: boolean }[] = [
  { alias: "Cú Công nghệ", text: "Mình làm ứng dụng, cần bạn lo kinh doanh." },
  { alias: "Hải âu Kinh doanh", text: "Mình từng làm mô hình doanh thu. Ý tưởng là gì vậy?" },
  { alias: "Bạn", text: "Phân loại rác cho ký túc xá. Lập đội thử nhé!", mine: true },
];

const COMMENTS = [
  {
    alias: "Sóng Xanh",
    tag: "RISK",
    tone: "bg-warning-subtle text-warning",
    text: "Nhớ tính chỗ nhận và trả sách nhé.",
  },
  {
    alias: "Tre Mới",
    tag: "JOIN_TEAM",
    tone: "bg-system-subtle text-system",
    text: "Mình làm được phần tìm sách theo mã vạch.",
  },
] as const;

const TEAM: readonly { code: string; role: string }[] = [
  { code: "DUT", role: "Trưởng nhóm" },
  { code: "DUE", role: "Thành viên" },
  { code: "VKU", role: "Thành viên" },
];

const CHECKS: readonly { text: string; ok: boolean }[] = [
  { text: "Đội đủ quy mô theo thể lệ", ok: true },
  { text: "Tệp thuyết minh đã kiểm tra", ok: true },
  { text: "Đường dẫn sản phẩm chưa mở được", ok: false },
];

const MORE: readonly {
  icon: keyof typeof paths;
  title: string;
  body: string;
  tint: string;
  ink: string;
}[] = [
  {
    icon: "trophy",
    title: "Một cổng cho mọi cuộc thi",
    body: "Lọc theo đơn vị và lĩnh vực, theo dõi đếm ngược hạn đăng ký.",
    tint: "#fff1e6",
    ink: "#c2410c",
  },
  {
    icon: "chart",
    title: "Kết quả công khai",
    body: "Đội đạt giải được công bố kèm trường và sản phẩm.",
    tint: "#fdf2f8",
    ink: "#be185d",
  },
  {
    icon: "profile",
    title: "Hồ sơ năng lực của riêng bạn",
    body: "Giữ lại thành tích sau mỗi cuộc thi, bạn chọn phần nào công khai.",
    tint: "#f5f3ff",
    ink: "#6d28d9",
  },
];

function Illustration({
  className,
  children,
}: {
  readonly className: string;
  readonly children: ReactNode;
}) {
  return (
    <div aria-hidden="true" data-illustration="true" className={className}>
      {children}
    </div>
  );
}

// Bí danh Bảng tin theo mẫu "<cảnh vật> <sắc thái>" của packages/core/src/feed/alias.ts.
function FeedIllustration() {
  return (
    <Illustration className="flex h-full flex-col gap-3 rounded-2xl bg-surface p-4 text-sm text-text shadow-lg max-sm:hidden sm:p-5">
      <div className={styles.pop}>
        <div className="flex items-center justify-between gap-3">
          <span className="font-semibold">Mây Sáng</span>
          <span className="text-xs text-muted">5 phút trước</span>
        </div>
        <p className="mt-1.5">
          Ứng dụng đổi sách cũ giữa các trường. Mọi người thấy có khả thi không?
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2 text-xs font-medium">
          <span className="rounded-full bg-primary-subtle px-2.5 py-1 text-primary-hover">
            {REACTION_LABELS.CREATIVE} 12
          </span>
          <span className="rounded-full bg-success-subtle px-2.5 py-1 text-success">
            {REACTION_LABELS.FEASIBLE} 8
          </span>
        </div>
      </div>
      {COMMENTS.map((comment) => (
        <div key={comment.alias} className={`${styles.pop} rounded-xl bg-surface-sunken p-3`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{comment.alias}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${comment.tone}`}>
              {TAG_LABELS[comment.tag]}
            </span>
          </div>
          <p className="mt-0.5">{comment.text}</p>
        </div>
      ))}
    </Illustration>
  );
}

function ChatIllustration() {
  return (
    <Illustration className="h-full rounded-2xl bg-surface p-4 text-sm text-text shadow-lg sm:p-5">
      <div className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <span className="font-semibold">Phòng thảo luận</span>
        <span className="rounded-full bg-primary-subtle px-3 py-0.5 font-mono font-semibold text-primary-hover">
          11:42
        </span>
      </div>
      <div className="mt-3 grid gap-3">
        {CHAT.map((message) => (
          <div
            key={message.alias}
            className={`${styles.pop} ${message.mine ? "justify-self-end text-right" : "justify-self-start"}`}
          >
            <span className="block text-xs font-medium text-muted">{message.alias}</span>
            <span
              className={`mt-0.5 inline-block rounded-2xl px-3.5 py-2 text-left ${
                message.mine ? "bg-primary text-white" : "bg-surface-sunken"
              }`}
            >
              {message.text}
            </span>
          </div>
        ))}
      </div>
    </Illustration>
  );
}

function TeamIllustration() {
  return (
    <Illustration className="rounded-xl bg-surface-page p-4 text-sm max-sm:hidden">
      <div className="grid grid-cols-3 gap-2 text-center">
        {TEAM.map((member) => (
          <div
            key={member.code}
            className={`${styles.pop} flex flex-col items-center rounded-lg border border-border bg-surface px-1 py-3`}
          >
            <Image
              src={`/schools/${member.code.toLowerCase()}.png`}
              alt=""
              width={32}
              height={32}
            />
            <span className="mt-1.5 font-mono text-xs font-semibold">{member.code}</span>
            <span className="text-xs text-muted">{member.role}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 rounded-lg bg-success-subtle px-3 py-2 font-medium text-success">
        Đủ điều kiện: 3 thành viên, 3 trường
      </div>
    </Illustration>
  );
}

function CheckIllustration() {
  return (
    <Illustration className="grid content-center gap-2 rounded-xl bg-surface-page p-4 text-sm max-sm:hidden">
      {CHECKS.map((check) => (
        <div
          key={check.text}
          className={`${styles.pop} flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2.5`}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`shrink-0 ${check.ok ? "text-success" : "text-warning-strong"}`}
          >
            <path d={check.ok ? "M5 12.5l4.5 4.5L19 7.5" : "M12 6v7m0 4v.5"} />
          </svg>
          <span className="min-w-0 flex-1 font-medium">{check.text}</span>
          {!check.ok && <span className="shrink-0 font-semibold text-warning">Cần sửa</span>}
        </div>
      ))}
    </Illustration>
  );
}

function FeatureCard({
  title,
  body,
  children,
}: {
  readonly title: string;
  readonly body: string;
  readonly children: ReactNode;
}) {
  return (
    <li
      className={`${styles.reveal} grid gap-5 sm:grid-rows-[1fr_auto] rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-7`}
    >
      {children}
      <div>
        <h3 className="text-xl">{title}</h3>
        <p className="mt-2 text-muted">{body}</p>
      </div>
    </li>
  );
}

function FindTeamPanel({
  title,
  body,
  href,
  linkLabel,
  children,
}: {
  readonly title: string;
  readonly body: string;
  readonly href: Route;
  readonly linkLabel: string;
  readonly children: ReactNode;
}) {
  return (
    <li className="flex flex-col gap-5 p-5 sm:p-8 lg:row-span-2 lg:grid lg:grid-rows-subgrid lg:gap-6 lg:p-10">
      <div>
        <h3 className="text-2xl md:text-3xl">{title}</h3>
        <p className="mt-3 text-pretty text-blue-100">{body}</p>
        <Link
          href={href}
          prefetch={false}
          className="mt-2 inline-flex min-h-touch items-center font-semibold text-white underline decoration-white/50 underline-offset-4 hover:decoration-white"
        >
          {linkLabel}
        </Link>
      </div>
      {children}
    </li>
  );
}

export function GuestFeatures() {
  return (
    <section aria-labelledby="tinh-nang" className="mt-12 md:mt-16">
      <p className="text-sm font-semibold text-primary">Vì sao chọn UD_NEXUS</p>
      <h2 id="tinh-nang" className="mt-1 text-2xl text-balance md:text-3xl">
        Hai cách tìm đồng đội, đều bắt đầu ẩn danh
      </h2>
      <ul
        className={`${styles.reveal} ${styles.band} mt-6 grid rounded-2xl max-lg:divide-y max-lg:divide-white/20 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:divide-x lg:divide-white/20`}
      >
        <FindTeamPanel
          title="Có ý tưởng? Đăng lên Bảng tin"
          body="Chia sẻ ý tưởng bằng bí danh, nhận góp ý từ cộng đồng sinh viên, rồi kết nối ẩn danh với người hợp ý."
          href="/feed"
          linkLabel="Xem Bảng tin"
        >
          <FeedIllustration />
        </FindTeamPanel>
        <FindTeamPanel
          title="Chưa có đội? Gặp nhau 12 phút"
          body="Vào Phiên ghép đội, trò chuyện bằng bí danh với sinh viên quan tâm cùng cuộc thi, rồi cùng quyết định có lập đội hay không."
          href="/competitions"
          linkLabel="Tìm cuộc thi có phiên ghép đội"
        >
          <ChatIllustration />
        </FindTeamPanel>
      </ul>
    </section>
  );
}

export function GuestMoreFeatures() {
  return (
    <section aria-labelledby="dong-hanh" className="mt-12 md:mt-16">
      <p className="text-sm font-semibold text-primary">Từ lập đội đến nhận giải</p>
      <h2 id="dong-hanh" className="mt-1 max-w-2xl text-2xl text-balance md:text-3xl">
        Luôn biết đội mình cần làm gì tiếp theo
      </h2>
      <ul className="mt-6 grid gap-4 lg:grid-cols-2">
        <FeatureCard
          title="Lập đội linh hoạt, rõ điều kiện"
          body="Hỗ trợ cả đội cùng trường và đội liên trường tùy thể lệ cuộc thi. Mời bạn vào đội bằng mã 6 ký tự và xem ngay điều kiện còn thiếu."
        >
          <TeamIllustration />
        </FeatureCard>
        <FeatureCard
          title="Biết cần sửa gì trước khi nộp"
          body="Hệ thống kiểm tra tệp và đường dẫn sản phẩm, chỉ ra mục cần sửa để bạn kịp hạn."
        >
          <CheckIllustration />
        </FeatureCard>
      </ul>
      <ul className="mt-6 grid gap-5 md:grid-cols-3">
        {MORE.map((feature) => (
          <li key={feature.title} className="flex gap-3">
            <span
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg"
              style={{ backgroundColor: feature.tint, color: feature.ink }}
            >
              <svg
                aria-hidden="true"
                width="24"
                height="24"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={paths[feature.icon]} />
              </svg>
            </span>
            <div>
              <h3 className="text-base">{feature.title}</h3>
              <p className="mt-0.5 text-sm text-muted">{feature.body}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
