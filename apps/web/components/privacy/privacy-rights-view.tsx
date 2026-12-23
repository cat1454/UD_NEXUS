"use client";
// Trang Quyền dữ liệu cá nhân (SC-07, U04, QT12, T-187).
import Link from "next/link";

import { actionStyles } from "@/components/ui/action-styles";

import { ConsentSection } from "./consent-section";
import { DeletionSection } from "./deletion-section";
import { ExportSection } from "./export-section";
import { useDataRequest } from "./use-data-request";

export function PrivacyRightsView() {
  const deletion = useDataRequest("DELETE");

  // Worker xóa xong thì thu hồi mọi phiên, nên lượt hỏi trạng thái kế tiếp nhận 401.
  if (deletion.isSignedOut && deletion.isOpen) {
    return (
      <div role="status" className="mx-auto flex max-w-xl flex-col items-start gap-4 py-10">
        <h1 className="text-2xl">Tài khoản đã được xóa</h1>
        <p className="text-muted">
          Danh tính và nội dung của bạn đã được ẩn danh hóa. Bạn đã đăng xuất trên mọi thiết bị.
        </p>
        {/* Tải lại cả trang để thanh đầu trang bỏ thông tin tài khoản cũ. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className={actionStyles("secondary")}>
          Về trang chủ
        </a>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl md:text-3xl">Quyền dữ liệu cá nhân</h1>
        <p className="text-muted">
          Xem{" "}
          <Link
            href={{ pathname: "/privacy" }}
            className="font-medium text-primary underline underline-offset-4 hover:text-primary-hover"
          >
            Chính sách dữ liệu cá nhân
          </Link>{" "}
          để biết UD_NEXUS dùng dữ liệu vào việc gì và lưu bao lâu.
        </p>
      </header>
      <ConsentSection />
      <ExportSection />
      <DeletionSection deletion={deletion} />
    </div>
  );
}
