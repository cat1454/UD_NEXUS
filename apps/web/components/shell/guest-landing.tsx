import Link from "next/link";
import type { ReactNode } from "react";

import { actionStyles } from "@/components/ui/action-styles";

import styles from "./guest-landing.module.css";
import { paths } from "./navigation";

// Các phần chỉ khách chưa đăng nhập thấy trên trang chủ. Mọi câu đều mô tả chức năng đã có
// (SC-01, SC-03, SC-06, SC-08, SC-09, phiên ghép đội, danh sách kiểm tra tiền nộp); không có số liệu
// hay lời nhận xét tự đặt.

type Glyph = keyof typeof paths | "upload";

const GLYPHS: Record<Glyph, string> = {
  ...paths,
  upload: "M12 16V4m-5 5 5-5 5 5M4 15v4q0 1 1 1h14q1 0 1-1v-4",
};

// Màu nền ô biểu tượng lấy từ các nan logo; chữ trên nền nhạt dùng màu đậm cùng họ cho đủ tương phản.
const FEATURES: readonly {
  icon: Glyph;
  title: string;
  body: string;
  tint: string;
  ink: string;
}[] = [
  {
    icon: "trophy",
    title: "Một cổng cho mọi cuộc thi",
    body: "Xem cuộc thi của các trường thành viên ở cùng một nơi, lọc theo đơn vị và lĩnh vực, theo dõi đếm ngược hạn đăng ký.",
    tint: "#fff1e6",
    ink: "#c2410c",
  },
  {
    icon: "chat",
    title: "Phiên ghép đội lúc 20:00",
    body: "Chưa có đội? Trò chuyện ẩn danh 12 phút bằng bí danh với sinh viên trường khác, rồi cùng quyết định có lập đội hay không.",
    tint: "#eff6ff",
    ink: "#1d4ed8",
  },
  {
    icon: "people",
    title: "Đội liên trường, rõ điều kiện",
    body: "Mời bạn vào đội bằng mã 6 ký tự. Không gian đội cho biết đội còn thiếu gì để đủ điều kiện liên trường.",
    tint: "#ecfdf5",
    ink: "#047857",
  },
  {
    icon: "upload",
    title: "Nộp bài có danh sách kiểm tra",
    body: "Trước khi nộp, hệ thống kiểm tra tệp và đường dẫn sản phẩm, chỉ ra mục nào cần sửa để bạn kịp hạn.",
    tint: "#ecfeff",
    ink: "#0e7490",
  },
  {
    icon: "chart",
    title: "Kết quả công khai, minh bạch",
    body: "Ban tổ chức công bố đội đạt giải trên trang kết quả công khai, kèm trường và sản phẩm của từng đội.",
    tint: "#fdf2f8",
    ink: "#be185d",
  },
  {
    icon: "profile",
    title: "Hồ sơ năng lực của riêng bạn",
    body: "Thành tích và thẻ tổng kết sau mỗi cuộc thi được giữ lại trong hồ sơ. Bạn chọn phần nào công khai.",
    tint: "#f5f3ff",
    ink: "#6d28d9",
  },
];

const JOURNEY = [
  [
    "Đăng nhập và xác minh",
    "Dùng tài khoản Google đang có. Email trường ĐHĐN nhận huy hiệu ngay; email cá nhân xác minh một lần bằng mã OTP 6 số.",
  ],
  [
    "Lập đội",
    "Đăng ký cùng đội của bạn bằng mã mời, hoặc vào Phiên ghép đội lúc 20:00 để tìm đồng đội ở trường khác.",
  ],
  ["Nộp bài", "Nộp tệp và đường dẫn sản phẩm trước hạn. Danh sách kiểm tra chỉ ra mục còn thiếu."],
  [
    "Nhận kết quả",
    "Giám khảo chấm bài, ban tổ chức công bố kết quả công khai. Đội xem kết quả chi tiết của mình riêng.",
  ],
] as const;

const FAQ: readonly { q: string; a: ReactNode }[] = [
  {
    q: "UD_NEXUS dành cho ai?",
    a: "Cho sinh viên 9 trường thành viên Đại học Đà Nẵng muốn tham gia cuộc thi đổi mới sáng tạo, cùng ban tổ chức, giám khảo và cố vấn của các cuộc thi đó.",
  },
  {
    q: "Chưa đăng nhập thì xem được gì?",
    a: "Bạn xem được cổng cuộc thi, trang chi tiết từng cuộc thi và kết quả đã công bố. Cần đăng nhập khi lập đội, ghép đội hoặc nộp bài.",
  },
  {
    q: "Tôi có phải tạo tài khoản và mật khẩu mới không?",
    a: "Không. Bạn đăng nhập bằng tài khoản Google đang có; UD_NEXUS không nhận mật khẩu của bạn.",
  },
  {
    q: "Trường tôi dùng email Microsoft 365 thì sao?",
    a: "Bạn vẫn đăng nhập bằng Google, rồi xác minh một lần bằng mã OTP 6 số gửi về email trường để nhận huy hiệu. Chưa có email trường thì khai báo Trường và MSSV khi lập đội.",
  },
  {
    q: "Chưa có đội thì tham gia thế nào?",
    a: "Vào Phiên ghép đội lúc 20:00. Mỗi lượt trò chuyện kéo dài 12 phút bằng bí danh, không hiện ảnh, tên thật hay trường, nên bạn làm quen bằng ý tưởng trước.",
  },
  {
    q: "Dữ liệu cá nhân của tôi được dùng thế nào?",
    a: (
      <>
        Bạn chấp thuận từng mục đích, như MSSV hay lịch sử trò chuyện 90 ngày, và có thể thu hồi,
        tải bản sao hoặc yêu cầu xóa tài khoản. Chi tiết ở{" "}
        <Link
          href="/privacy"
          prefetch={false}
          className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
        >
          Chính sách dữ liệu cá nhân
        </Link>
        .
      </>
    ),
  },
];

function Glyph({ name }: { readonly name: Glyph }) {
  return (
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
      <path d={GLYPHS[name]} />
    </svg>
  );
}

export function GuestFeatures() {
  return (
    <section aria-labelledby="tinh-nang" className="mt-16">
      <p className="text-sm font-semibold text-primary">Vì sao chọn UD_NEXUS</p>
      <h2 id="tinh-nang" className="mt-1 max-w-2xl text-2xl text-balance md:text-3xl">
        Mọi thứ cho một mùa thi, ở cùng một nơi
      </h2>
      <p className="mt-2 max-w-2xl text-muted">
        Từ lúc tìm cuộc thi đến ngày nhận kết quả, bạn và đồng đội không phải chuyển qua lại giữa
        nhiều nhóm chat và biểu mẫu.
      </p>
      <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature) => (
          <li
            key={feature.title}
            className={`${styles.reveal} ${styles.card} rounded-xl border border-border bg-surface p-5 shadow-sm`}
          >
            <span
              className="inline-flex size-11 items-center justify-center rounded-lg"
              style={{ backgroundColor: feature.tint, color: feature.ink }}
            >
              <Glyph name={feature.icon} />
            </span>
            <h3 className="mt-4 text-base font-semibold">{feature.title}</h3>
            <p className="mt-1 text-sm text-muted">{feature.body}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function GuestJourney() {
  return (
    <section aria-labelledby="hanh-trinh" className="mt-16">
      <p className="text-sm font-semibold text-primary">Cách hoạt động</p>
      <h2 id="hanh-trinh" className="mt-1 text-2xl text-balance md:text-3xl">
        Hành trình của một đội thi
      </h2>
      <ol className={`${styles.journey} mt-6 grid gap-4 md:grid-cols-4`}>
        {JOURNEY.map(([title, body], index) => (
          <li
            key={title}
            className={`${styles.reveal} relative rounded-xl border border-border bg-surface p-5 md:bg-transparent md:border-transparent md:p-3 md:text-center`}
          >
            <span
              aria-hidden="true"
              className="relative inline-flex size-12 items-center justify-center rounded-full bg-primary font-mono text-lg font-semibold text-white ring-4 ring-surface-page"
            >
              {index + 1}
            </span>
            <h3 className="mt-3 text-base font-semibold">
              <span className="sr-only">Bước {index + 1}: </span>
              {title}
            </h3>
            <p className="mt-1 text-sm text-muted">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function GuestFaq() {
  return (
    <section
      aria-labelledby="hoi-dap"
      className="mt-16 grid gap-6 lg:grid-cols-[1fr_2fr] lg:gap-12"
    >
      <div>
        <p className="text-sm font-semibold text-primary">Hỏi đáp</p>
        <h2 id="hoi-dap" className="mt-1 text-2xl text-balance md:text-3xl">
          Câu hỏi thường gặp
        </h2>
        <p className="mt-2 text-muted">Những điều sinh viên hay hỏi trước khi đăng nhập lần đầu.</p>
      </div>
      <div className="divide-y divide-border rounded-xl border border-border bg-surface">
        {FAQ.map(({ q, a }) => (
          <details key={q} className={styles.faq}>
            <summary className="flex min-h-touch cursor-pointer items-center justify-between gap-4 px-5 py-4 font-medium hover:text-primary">
              {q}
              <span
                aria-hidden="true"
                className={`${styles.sign} inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-lg leading-none text-primary`}
              >
                +
              </span>
            </summary>
            <p className="px-5 pb-5 text-muted">{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

// Tên liên kết khác hai nút ở hero để mỗi tên chỉ trỏ một chỗ trong vùng nội dung chính.
export function GuestFinalCta() {
  return (
    <section
      aria-labelledby="bat-dau"
      className={`${styles.cta} mt-16 overflow-hidden rounded-2xl px-6 py-10 text-white sm:px-10 md:py-14`}
    >
      <h2 id="bat-dau" className="max-w-xl text-2xl text-balance text-white md:text-3xl">
        Ý tưởng của bạn đang chờ đồng đội
      </h2>
      <p className="mt-3 max-w-xl text-pretty text-white/85">
        Đăng nhập một lần bằng Google, xác minh sinh viên và sẵn sàng cho cuộc thi tiếp theo.
      </p>
      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <Link
          href="/login"
          prefetch={false}
          className={actionStyles("secondary") + " border-transparent max-sm:min-h-[52px]"}
        >
          Bắt đầu với Google
        </Link>
        <Link
          href="/competitions"
          prefetch={false}
          className="inline-flex min-h-touch items-center justify-center rounded-lg border border-white/60 px-5 py-2 font-semibold text-white transition-colors hover:bg-white/10 max-sm:min-h-[52px]"
        >
          Xem tất cả cuộc thi
        </Link>
      </div>
    </section>
  );
}
