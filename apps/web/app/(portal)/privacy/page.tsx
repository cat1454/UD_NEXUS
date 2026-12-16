import { CONSENT_POLICY_VERSION } from "@ud-nexus/core";
import type { Metadata } from "next";
import type { ReactNode } from "react";

import { CONSENT_ITEMS } from "@/components/login/login-logic";

export const metadata: Metadata = { title: "Chính sách dữ liệu cá nhân | UD_NEXUS" };

interface PolicySectionProps {
  readonly title: string;
  readonly children: ReactNode;
}

function PolicySection({ title, children }: PolicySectionProps) {
  return (
    <section className="mt-8">
      <h2 className="text-xl">{title}</h2>
      <div className="mt-3 flex flex-col gap-3">{children}</div>
    </section>
  );
}

// Bản chính sách công khai mà SC-05 dẫn tới trước khi chấp thuận (QT12, T-040). Không cần đăng nhập.
// Mục đích lấy từ CONSENT_ITEMS để khớp màn hình chấp thuận. Đổi nội dung ở đây thì tăng
// CONSENT_POLICY_VERSION để người dùng được hỏi lại.
export default function PrivacyPolicyPage() {
  return (
    <article className="max-w-3xl">
      <h1 className="text-2xl md:text-3xl">Chính sách dữ liệu cá nhân</h1>
      <p className="mt-3 text-muted">
        Phiên bản {CONSENT_POLICY_VERSION}. Theo Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 và Nghị
        định số 356/2025/NĐ-CP.
      </p>

      <PolicySection title="Dữ liệu và mục đích sử dụng">
        <p>
          Khi bạn đăng nhập bằng Google, UD_NEXUS nhận họ tên và địa chỉ email của bạn. Hệ thống
          không nhận mật khẩu Google. Các mục đích dưới đây được hỏi riêng trước khi bạn dùng hệ
          thống.
        </p>
        <dl className="flex flex-col gap-3">
          {CONSENT_ITEMS.map((item) => (
            <div key={item.purpose} className="rounded-md border border-border bg-surface p-4">
              <dt className="font-semibold">
                {item.label} ({item.required ? "bắt buộc" : "tùy chọn"})
              </dt>
              <dd className="mt-1 text-muted">{item.description}</dd>
            </div>
          ))}
        </dl>
      </PolicySection>

      <PolicySection title="Thời gian lưu tin nhắn">
        <p>
          Hệ thống lưu tin nhắn trong Phiên ghép đội, kênh kết nối 7 ngày và kênh trao đổi trên
          Bảng tin tối đa 90 ngày kể từ khi gửi. Nếu tin nhắn liên quan đến báo cáo vi phạm đang
          xử lý, hệ thống giữ lại nội dung cần thiết làm bằng chứng. Trong vòng 180 ngày kể từ khi
          giải quyết báo cáo, hệ thống phải ẩn danh hóa hoặc xóa nội dung bản sao bằng chứng.
        </p>
      </PolicySection>

      <PolicySection title="Quyền của bạn">
        <ul className="flex list-disc flex-col gap-2 pl-5">
          <li>Thu hồi chấp thuận.</li>
          <li>Nhận bản sao dữ liệu cá nhân của bạn.</li>
          <li>
            Yêu cầu xóa tài khoản. Dữ liệu cần giữ để hồ sơ cuộc thi không bị sai lệch (thành viên
            đội, bảng điểm, nhật ký kiểm toán) được ẩn danh hóa thay vì xóa.
          </li>
        </ul>
        <p>Các quyền này nằm tại Hồ sơ → Quyền dữ liệu sau khi bạn đăng nhập.</p>
      </PolicySection>

      <PolicySection title="Khi có sự cố lộ dữ liệu">
        <p>
          Sự cố được ghi nhận, xử lý và thông báo cho cơ quan chức năng cùng người bị ảnh hưởng theo
          thời hạn luật định.
        </p>
      </PolicySection>
    </article>
  );
}
