import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { CONSENT_ITEMS } from "@/components/login/login-logic";
import { actionStyles } from "@/components/ui/action-styles";
import { publicPageMetadata } from "@/lib/seo";
import { getViewer } from "@/lib/shell/current";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/privacy",
    title: "Chính sách dữ liệu cá nhân",
    description:
      "UD_NEXUS thu thập dữ liệu nào, dùng vào việc gì, lưu tin nhắn bao lâu và cách bạn thu hồi chấp thuận, nhận bản sao dữ liệu hoặc xóa tài khoản.",
  });
}

// Mục lục chỉ sắp xếp lại cách trình bày; nội dung chính sách giữ nguyên từng chữ.
const SECTIONS = [
  ["du-lieu", "Dữ liệu và mục đích sử dụng"],
  ["luu-tin-nhan", "Thời gian lưu tin nhắn"],
  ["quyen", "Quyền của bạn"],
  ["su-co", "Khi có sự cố lộ dữ liệu"],
] as const;

type SectionId = (typeof SECTIONS)[number][0];

interface PolicySectionProps {
  readonly id: SectionId;
  readonly children: ReactNode;
}

function PolicySection({ id, children }: PolicySectionProps) {
  const title = SECTIONS.find(([key]) => key === id)![1];
  return (
    <section id={id} aria-labelledby={`${id}-tieu-de`} className="mt-8 scroll-mt-6">
      <h2 id={`${id}-tieu-de`} className="text-xl">
        {title}
      </h2>
      <div className="mt-3 flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Contents({ className }: { readonly className?: string }) {
  return (
    <ul className={className}>
      {SECTIONS.map(([id, title]) => (
        <li key={id}>
          <a
            href={`#${id}`}
            className="inline-flex min-h-touch items-center text-sm text-muted underline-offset-4 hover:text-primary hover:underline"
          >
            {title}
          </a>
        </li>
      ))}
    </ul>
  );
}

// Bản chính sách công khai mà SC-05 dẫn tới trước khi chấp thuận (QT12, T-040). Không cần đăng nhập.
// Mục đích lấy từ CONSENT_ITEMS để khớp màn hình chấp thuận. Đổi nội dung ở đây thì tăng
// CONSENT_POLICY_VERSION để người dùng được hỏi lại.
export default async function PrivacyPolicyPage() {
  const isGuest = (await getViewer()) === null;
  return (
    <div className="lg:grid lg:grid-cols-[14rem_minmax(0,48rem)] lg:gap-10">
      <nav aria-label="Trên trang này" className="max-lg:hidden">
        <div className="sticky top-6">
          <p className="text-sm font-semibold text-text">Trên trang này</p>
          <Contents className="mt-1" />
        </div>
      </nav>
      <article className="max-w-3xl">
        <h1 className="text-2xl md:text-3xl">Chính sách dữ liệu cá nhân</h1>
        <p className="mt-3 text-muted">
          Phiên bản {CONSENT_POLICY_VERSION}. Theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và
          Nghị định số 356/2025/NĐ-CP.
        </p>
        <p className="mt-2 text-sm text-muted">Bạn không cần đăng nhập để đọc trang này.</p>
        <details className="mt-4 rounded-md border border-border bg-surface px-4 lg:hidden">
          <summary className="flex min-h-touch cursor-pointer items-center text-sm font-semibold">
            Trên trang này
          </summary>
          <Contents className="pb-2" />
        </details>

        <PolicySection id="du-lieu">
          <p>
            Khi bạn đăng nhập bằng Google, UD_NEXUS nhận họ tên và địa chỉ email của bạn. Hệ thống
            không nhận mật khẩu Google. Các mục đích dưới đây được hỏi riêng trước khi bạn dùng hệ
            thống.
          </p>
          <dl className="flex flex-col gap-3">
            {CONSENT_ITEMS.map((item) => (
              <div key={item.purpose} className="rounded-md border border-border bg-surface p-4">
                <dt className="flex flex-wrap items-center gap-2 font-semibold">
                  {item.label}
                  <span
                    className={
                      item.required
                        ? "rounded-full bg-primary-subtle px-2.5 py-0.5 text-xs font-semibold text-primary"
                        : "rounded-full bg-surface-sunken px-2.5 py-0.5 text-xs font-semibold text-muted"
                    }
                  >
                    {item.required ? "Bắt buộc" : "Tùy chọn"}
                  </span>
                </dt>
                <dd className="mt-1 text-muted">{item.description}</dd>
              </div>
            ))}
          </dl>
        </PolicySection>

        <PolicySection id="luu-tin-nhan">
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>
              Tin nhắn trong Phiên ghép đội, kênh kết nối 7 ngày và kênh trao đổi trên Bảng tin được
              lưu tối đa 90 ngày kể từ khi gửi.
            </li>
            <li>
              Nếu tin nhắn liên quan đến báo cáo vi phạm đang xử lý, hệ thống giữ lại nội dung cần
              thiết làm bằng chứng.
            </li>
            <li>
              Trong vòng 180 ngày kể từ khi giải quyết báo cáo, hệ thống phải ẩn danh hóa hoặc xóa
              nội dung bản sao bằng chứng.
            </li>
          </ul>
        </PolicySection>

        <PolicySection id="quyen">
          <ul className="flex list-disc flex-col gap-2 pl-5">
            <li>Thu hồi chấp thuận.</li>
            <li>Nhận bản sao dữ liệu cá nhân của bạn.</li>
            <li>
              Yêu cầu xóa tài khoản. Dữ liệu cần giữ để hồ sơ cuộc thi không bị sai lệch (thành viên
              đội, bảng điểm, nhật ký hệ thống) được ẩn danh hóa thay vì xóa.
            </li>
          </ul>
          <p>Các quyền này nằm tại Hồ sơ → Quyền dữ liệu sau khi bạn đăng nhập.</p>
          <div>
            <Link
              href={
                isGuest
                  ? { pathname: "/login", query: { returnTo: "/me/privacy" } }
                  : { pathname: "/me/privacy" }
              }
              prefetch={false}
              className={actionStyles("secondary")}
            >
              {isGuest ? "Đăng nhập" : "Mở Quyền dữ liệu"}
            </Link>
          </div>
        </PolicySection>

        <PolicySection id="su-co">
          <p>
            Sự cố được ghi nhận, xử lý và thông báo cho cơ quan chức năng cùng người bị ảnh hưởng
            theo thời hạn luật định.
          </p>
        </PolicySection>
      </article>
    </div>
  );
}
