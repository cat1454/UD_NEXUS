import type { Route } from "next";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { REACTION_LABELS, TAG_LABELS } from "@/components/feed/feed-model";

import styles from "./guest-landing.module.css";

// Phần tính năng trên trang chủ khách: hai cách tìm đồng đội và một hồ sơ đội mẫu, hình minh họa dựng
// bằng HTML theo đúng chữ và quy tắc của màn hình thật. Hình minh họa chỉ để trang trí nên ẩn với trình đọc màn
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

/** Năm việc nền tảng lo cùng đội, theo thứ tự đội gặp. */
const SUPPORT: readonly (readonly [string, string])[] = [
  ["Một cổng cho mọi cuộc thi", "Lọc theo đơn vị và lĩnh vực, theo dõi đếm ngược hạn đăng ký."],
  [
    "Lập đội rõ điều kiện",
    "Mời bạn vào đội bằng mã 6 ký tự, cùng trường hay liên trường tùy thể lệ, và xem ngay điều kiện còn thiếu.",
  ],
  [
    "Biết cần sửa gì trước khi nộp",
    "Hệ thống kiểm tra tệp và đường dẫn sản phẩm, chỉ ra mục cần sửa để bạn kịp hạn.",
  ],
  ["Kết quả công khai", "Đội đạt giải được công bố kèm trường và sản phẩm."],
  [
    "Hồ sơ năng lực của riêng bạn",
    "Giữ lại thành tích sau mỗi cuộc thi, bạn chọn phần nào công khai.",
  ],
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
    <Illustration className="flex flex-col gap-3 self-end rounded-xl bg-surface p-4 text-sm text-text max-sm:hidden sm:p-5">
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
    <Illustration className="flex flex-col gap-4 self-end text-sm">
      <span className="text-7xl leading-none font-semibold tracking-tight text-accent tabular-nums md:text-8xl">
        7:42
      </span>
      <div className="grid gap-3">
        {CHAT.map((message) => (
          <div
            key={message.alias}
            className={`${styles.pop} ${message.mine ? "justify-self-end text-right" : "justify-self-start"}`}
          >
            <span className="block text-xs font-medium text-blue-100">{message.alias}</span>
            <span
              className={`mt-0.5 inline-block rounded-xl px-3.5 py-2 text-left text-text ${
                message.mine ? "bg-accent" : "bg-white"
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
    <Illustration className="text-sm">
      <div className="grid grid-cols-3 gap-2">
        {TEAM.map((member) => (
          <div key={member.code} className={`${styles.pop} flex items-center gap-2.5 py-1`}>
            <Image
              src={`/schools/${member.code.toLowerCase()}.png`}
              alt=""
              width={36}
              height={36}
              className="rounded-full bg-white p-0.5"
            />
            <span className="min-w-0">
              <span className="block font-semibold">{member.code}</span>
              <span className="block truncate text-xs text-muted">{member.role}</span>
            </span>
          </div>
        ))}
      </div>
      <p className="mt-4 w-fit rounded-md bg-success-subtle px-3 py-1.5 font-semibold text-success">
        Đủ điều kiện: 3 thành viên, 3 trường
      </p>
    </Illustration>
  );
}

function CheckIllustration() {
  return (
    <Illustration className="border-b border-border text-sm">
      {CHECKS.map((check) => (
        <div
          key={check.text}
          className={`${styles.pop} flex items-center gap-3 border-t border-border py-3`}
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

function FindTeamPanel({
  title,
  body,
  href,
  linkLabel,
  dark = false,
  children,
}: {
  readonly title: string;
  readonly body: string;
  readonly href: Route;
  readonly linkLabel: string;
  /** Nền xanh đậm, chữ trắng; bỏ trống thì nền xanh nhạt như khung đầu. */
  readonly dark?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <li
      className={`${styles.reveal} ${dark ? styles.band : "bg-hero"} flex flex-col gap-6 rounded-xl p-5 sm:p-8 lg:row-span-2 lg:grid lg:grid-rows-subgrid`}
    >
      <div>
        <h3 className="text-2xl text-balance md:text-3xl">{title}</h3>
        <p className={`mt-3 text-pretty ${dark ? "text-blue-100" : "text-text"}`}>{body}</p>
        <Link
          href={href}
          prefetch={false}
          className={`mt-1 inline-flex min-h-touch items-center font-semibold underline underline-offset-4 ${
            dark
              ? "text-white decoration-white/50 hover:decoration-white"
              : "text-primary hover:text-primary-hover"
          }`}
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
      <h2 id="tinh-nang" className="max-w-3xl text-3xl text-balance md:text-4xl">
        Hai cách tìm đồng đội, đều bắt đầu ẩn danh
      </h2>
      <ul className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:grid-rows-[auto_1fr]">
        <FindTeamPanel
          title="Có ý tưởng? Đăng lên Bảng tin"
          body="Chia sẻ ý tưởng bằng bí danh, nhận góp ý từ cộng đồng sinh viên, rồi kết nối ẩn danh với người hợp ý."
          href="/feed"
          linkLabel="Xem Bảng tin"
        >
          <FeedIllustration />
        </FindTeamPanel>
        <FindTeamPanel
          dark
          title="Chưa có đội? Gặp nhau 8 phút"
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
    <section
      aria-labelledby="dong-hanh"
      className="mt-12 grid gap-8 md:mt-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-center lg:gap-16"
    >
      <div>
        <h2 id="dong-hanh" className="text-3xl text-balance md:text-4xl">
          Luôn biết đội mình cần làm gì tiếp theo
        </h2>
        <ul className="mt-6 border-b border-border">
          {SUPPORT.map(([title, body]) => (
            <li
              key={title}
              className="grid gap-x-6 gap-y-1 border-t border-border py-4 sm:grid-cols-[13rem_minmax(0,1fr)]"
            >
              <h3 className="text-base">{title}</h3>
              <p className="text-muted">{body}</p>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-6 rounded-xl bg-hero p-6 max-sm:hidden sm:p-8">
        <p aria-hidden="true" className="text-xl font-semibold">
          Đội Ký túc xá Xanh
        </p>
        <TeamIllustration />
        <CheckIllustration />
      </div>
    </section>
  );
}
