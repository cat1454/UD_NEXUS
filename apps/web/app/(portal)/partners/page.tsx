import type { Metadata } from "next";

import { CONTACT } from "@/components/shell/contact";
import { CopyButton } from "@/components/ui/copy-button";
import { actionStyles } from "@/components/ui/action-styles";
import { Icon } from "@/components/ui/icons";
import { publicPageMetadata } from "@/lib/seo";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/partners",
    title: "Gói dành cho doanh nghiệp",
    description:
      "Quyền lợi dự kiến của ba gói Miễn phí, Theo dõi và Đối tác dành cho doanh nghiệp quan tâm dự án sinh viên Đại học Đà Nẵng.",
  });
}

const PLANS = ["Miễn phí", "Theo dõi", "Đối tác"] as const;

// Quyền lợi theo docs/project/12-van-hanh-he-thong.md, mục 6.4. Gói sau có mọi quyền lợi của gói trước,
// nên mỗi dòng chỉ cần gói thấp nhất được hưởng.
const BENEFITS: readonly { label: string; from: (typeof PLANS)[number] }[] = [
  { label: "Xem cuộc thi và kết quả công khai", from: "Miễn phí" },
  { label: "Xem danh mục dự án mà đội đồng ý chia sẻ", from: "Theo dõi" },
  { label: "Lọc dự án và nhận cập nhật", from: "Theo dõi" },
  { label: "Gửi yêu cầu gặp đội", from: "Đối tác" },
  { label: "Đồng hành hoặc tài trợ cuộc thi", from: "Đối tác" },
];

const COMMITMENTS = [
  ["Sinh viên dùng miễn phí", "Lập đội, ghép đội, nộp bài và xem kết quả đều không mất phí."],
  [
    "Đội tự chọn chia sẻ",
    "Dự án chỉ hiện với doanh nghiệp khi đội đồng ý, và đội rút lại được. Hai bên chỉ nhận liên hệ của nhau khi đội nhận lời gặp.",
  ],
  [
    "Không bán điểm và dữ liệu cá nhân",
    "Không gói nào có điểm hay hồ sơ sinh viên. Nhà tài trợ không tác động đến kết quả chấm.",
  ],
  [
    "Không giữ tiền đầu tư",
    "Doanh nghiệp và đội tự ký thỏa thuận với nhau. UD_NEXUS không nhận hay chuyển khoản tiền này.",
  ],
] as const;

const MAIL_URL = `mailto:${CONTACT.email}?subject=${encodeURIComponent("Quan tâm gói doanh nghiệp UD_NEXUS")}`;

// Trang giới thiệu tĩnh (T-429): không thu tiền, không nhận thông tin, không tạo tài khoản doanh nghiệp.
export default function PartnersPage() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 md:gap-12">
      <header className="flex flex-col gap-3 rounded-lg bg-hero p-6 md:p-8">
        <h1 className="text-2xl text-balance md:text-3xl">Gói dành cho doanh nghiệp</h1>
        <p className="max-w-2xl text-muted text-pretty">
          Dành cho doanh nghiệp muốn theo dõi, đồng hành hoặc tìm dự án của sinh viên Đại học Đà
          Nẵng để đầu tư.
        </p>
        <p className="max-w-2xl rounded-md bg-warning-subtle px-4 py-3 text-warning">
          <strong className="font-semibold">
            Theo dõi và Đối tác là gói dự kiến, chưa mở bán.
          </strong>{" "}
          Quyền lợi có thể thay đổi. Mức giá chưa được chốt.
        </p>
      </header>

      <section aria-labelledby="so-sanh">
        <h2 id="so-sanh" className="text-xl">
          So sánh quyền lợi
        </h2>
        <div className="mt-4 overflow-hidden rounded-lg border border-border bg-surface shadow-sm">
          <table className="w-full table-fixed text-sm md:text-base">
            <caption className="sr-only">Quyền lợi của ba gói dành cho doanh nghiệp</caption>
            <thead>
              <tr className="border-b border-border bg-surface-sunken align-bottom">
                <th scope="col" className="w-[43%] px-3 py-3 text-left font-semibold md:px-5">
                  Quyền lợi
                </th>
                {PLANS.map((plan) => (
                  <th
                    key={plan}
                    scope="col"
                    className={`px-1 py-3 text-center font-semibold ${plan === "Đối tác" ? "bg-primary-subtle/60 text-primary" : ""}`}
                  >
                    {plan}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {BENEFITS.map(({ label, from }) => (
                <tr key={label}>
                  <th scope="row" className="px-3 py-3 text-left font-normal md:px-5">
                    {label}
                  </th>
                  {PLANS.map((plan, index) => (
                    <td
                      key={plan}
                      className={`px-1 py-3 text-center ${plan === "Đối tác" ? "bg-primary-subtle/40" : ""}`}
                    >
                      <Included value={index >= PLANS.indexOf(from)} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="cam-ket">
        <h2 id="cam-ket" className="text-xl">
          Nguyên tắc áp dụng cho mọi gói
        </h2>
        <dl className="mt-4 grid gap-x-10 gap-y-5 md:grid-cols-2">
          {COMMITMENTS.map(([title, body]) => (
            <div key={title} className="relative min-w-0 pl-11">
              <dt className="font-semibold">
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 left-0 inline-flex size-8 items-center justify-center rounded-md bg-primary-subtle text-primary"
                >
                  <Icon name="check" className="size-4" />
                </span>
                {title}
              </dt>
              <dd className="mt-1 text-muted text-pretty">{body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="lien-he" className="flex flex-col items-start gap-3">
        <h2 id="lien-he" className="text-xl">
          Quan tâm tới gói này?
        </h2>
        <p className="max-w-2xl text-muted text-pretty">
          Gửi email tới Văn phòng Đại học Đà Nẵng tại{" "}
          <span className="font-medium break-words text-text">{CONTACT.email}</span>. Trang này
          không nhận đăng ký hay thanh toán.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <a href={MAIL_URL} className={actionStyles("primary")}>
            Gửi email liên hệ
          </a>
          <CopyButton text={CONTACT.email} label="Sao chép địa chỉ" />
        </div>
      </section>
    </div>
  );
}

function Included({ value }: { readonly value: boolean }) {
  return value ? (
    <span className="inline-flex text-success">
      <Icon name="check" className="size-5" />
      <span className="sr-only">Có</span>
    </span>
  ) : (
    <span className="text-muted">
      <span aria-hidden="true">–</span>
      <span className="sr-only">Không</span>
    </span>
  );
}
