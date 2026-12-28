import Link from "next/link";
import type { ReactNode } from "react";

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
    "Giám khảo chấm bài, Ban tổ chức công bố kết quả công khai. Đội xem kết quả chi tiết của mình riêng.",
  ],
] as const;

const FAQ: readonly { q: string; a: ReactNode }[] = [
  {
    q: "UD_NEXUS dành cho ai?",
    a: "Sinh viên 9 trường thành viên Đại học Đà Nẵng, cùng Ban tổ chức, giám khảo và cố vấn của các cuộc thi.",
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
    a: "Bạn vẫn đăng nhập bằng Google, rồi nhập mã OTP gửi về email trường một lần. Chưa có email trường thì khai báo Trường và MSSV khi lập đội.",
  },
  {
    q: "Chưa có đội thì tham gia thế nào?",
    a: "Vào Phiên ghép đội và trò chuyện 8 phút bằng bí danh, không hiện ảnh, tên thật hay trường. Giờ mở phiên ghi trên thẻ từng cuộc thi.",
  },
  {
    q: "Dữ liệu cá nhân của tôi được dùng thế nào?",
    a: (
      <>
        Bạn đồng ý riêng từng mục và thu hồi được mục không bắt buộc. Bạn cũng tải được bản sao hoặc
        yêu cầu xóa tài khoản. Chi tiết ở{" "}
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
      <h2 id="hanh-trinh" className="text-3xl text-balance md:text-4xl">
        Hành trình của một đội thi
      </h2>
      <ol className="mt-6 grid gap-6 md:grid-cols-4 md:gap-5">
        {JOURNEY.map(([title, body], index) => (
          <li
            key={title}
            className={`${styles.reveal} flex gap-4 border-t-4 border-primary pt-3 md:block`}
          >
            <span
              aria-hidden="true"
              className="w-10 shrink-0 text-5xl leading-none font-semibold text-primary md:block"
            >
              {index + 1}
            </span>
            <div>
              <h3 className="text-lg md:mt-3">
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
      className="mt-12 grid gap-6 md:mt-16 lg:grid-cols-[1fr_2fr] lg:gap-16"
    >
      <div>
        <h2 id="hoi-dap" className="text-3xl text-balance md:text-4xl">
          Câu hỏi thường gặp
        </h2>
        <p className="mt-3 text-muted">Những điều sinh viên hay hỏi trước khi đăng nhập lần đầu.</p>
      </div>
      <div className="divide-y divide-border border-y border-border">
        {FAQ.map(({ q, a }) => (
          <FaqItem key={q} question={q} answer={a} />
        ))}
      </div>
    </section>
  );
}
