import Link from "next/link";
import type { ReactNode } from "react";

import { actionStyles } from "@/components/ui/action-styles";

import { FaqItem } from "./faq-item";
import styles from "./guest-landing.module.css";

// Các phần chỉ khách chưa đăng nhập thấy trên trang chủ. Mọi câu đều mô tả chức năng đã có
// (SC-01, SC-03, SC-06, SC-08, SC-09, phiên ghép đội, danh sách kiểm tra tiền nộp); không có số liệu
// hay lời nhận xét tự đặt.

const JOURNEY = [
  [
    "Đăng nhập và xác minh",
    "Dùng tài khoản Google đang có. Email trường Đại học Đà Nẵng nhận huy hiệu ngay; email cá nhân xác minh một lần bằng mã OTP 6 số.",
  ],
  [
    "Lập đội",
    "Đăng ký cùng đội của bạn bằng mã mời (cùng trường hoặc liên trường), hoặc vào Phiên ghép đội để tìm thêm đồng đội.",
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
    a: "Cho sinh viên 9 trường thành viên Đại học Đà Nẵng lập đội cùng trường hoặc liên trường tùy thể lệ từng cuộc thi, cùng ban tổ chức, giám khảo và cố vấn.",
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
    a: "Vào Phiên ghép đội; giờ phiên kế tiếp ghi trên thẻ từng cuộc thi. Mỗi lượt trò chuyện kéo dài 12 phút bằng bí danh, không hiện ảnh, tên thật hay trường, nên bạn làm quen bằng ý tưởng trước.",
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

export function GuestJourney() {
  return (
    <section aria-labelledby="hanh-trinh" className="mt-12 md:mt-16">
      <p className="text-sm font-semibold text-primary">Cách hoạt động</p>
      <h2 id="hanh-trinh" className="mt-1 text-2xl text-balance md:text-3xl">
        Hành trình của một đội thi
      </h2>
      <ol className={`${styles.journey} mt-6 grid gap-5 md:grid-cols-4 md:gap-4`}>
        {JOURNEY.map(([title, body], index) => (
          <li
            key={title}
            className={`${styles.reveal} relative flex gap-4 md:block md:p-3 md:text-center`}
          >
            <span
              aria-hidden="true"
              className="relative inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary font-mono text-lg font-semibold text-white ring-4 ring-surface-page"
            >
              {index + 1}
            </span>
            <div>
              <h3 className="text-base font-semibold md:mt-3">
                <span className="sr-only">Bước {index + 1}: </span>
                {title}
              </h3>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </div>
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
      className="mt-12 md:mt-16 grid gap-6 lg:grid-cols-[1fr_2fr] lg:gap-12"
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
          <FaqItem key={q} question={q} answer={a} />
        ))}
      </div>
    </section>
  );
}

// Nút đăng nhập trùng tên với nút ở hero vì cùng dẫn tới /login; nút cuộc thi giữ tên riêng.
export function GuestFinalCta() {
  return (
    <section
      aria-labelledby="bat-dau"
      className={`${styles.band} mt-12 md:mt-16 overflow-hidden rounded-2xl px-6 py-10 text-center sm:px-10 md:py-14`}
    >
      <h2 id="bat-dau" className="mx-auto max-w-xl text-2xl text-balance md:text-3xl">
        Ý tưởng của bạn đang chờ đồng đội
      </h2>
      <p className="mx-auto mt-3 max-w-xl text-pretty text-blue-100">
        Đăng nhập một lần bằng Google, xác minh sinh viên và sẵn sàng cho cuộc thi tiếp theo.
      </p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <Link
          href="/login"
          prefetch={false}
          className={actionStyles("secondary") + " max-sm:min-h-[52px]"}
        >
          Bắt đầu hành trình của bạn
        </Link>
        <Link
          href="/competitions"
          prefetch={false}
          className={`${actionStyles("secondary")} ${styles.ghost} max-sm:min-h-[52px]`}
        >
          Xem tất cả cuộc thi
        </Link>
      </div>
    </section>
  );
}
