import Link from "next/link";
import { notFound } from "next/navigation";
import { cx } from "@/components/ui/cx";
import { getViewer } from "@/lib/shell/current";
import { navigation } from "./navigation";
import { SymbolIcon } from "./symbol-icon";

const ITEM_META: Readonly<Record<string, { readonly description: string; readonly tone: string }>> =
  {
    "/admin/units": {
      description: "Duyệt hồ sơ đơn vị tổ chức, cấp đơn vị và mời người chủ trì.",
      tone: "bg-primary-subtle text-primary",
    },
    "/admin/email-domains": {
      description: "Quản lý tên miền email sinh viên và cán bộ của các trường ĐHĐN.",
      tone: "bg-success-subtle text-success",
    },
    "/admin/moderation": {
      description: "Xử lý báo cáo nội dung vi phạm từ bảng tin và phòng ghép đội.",
      tone: "bg-warning-subtle text-warning",
    },
    "/admin/roles": {
      description: "Cấp, thu hồi vai trò hệ thống và duyệt yêu cầu giảng viên.",
      tone: "bg-success-subtle text-success",
    },
    "/admin/audit-logs": {
      description: "Tra cứu lịch sử thao tác nhạy cảm và quyết định quản trị.",
      tone: "bg-info-subtle text-info",
    },
    "/admin/stats": {
      description: "Theo dõi số liệu cuộc thi, đội thi và hoạt động toàn hệ thống.",
      tone: "bg-info-subtle text-info",
    },
    "/organizer/competitions/new": {
      description: "Khởi tạo cuộc thi, cấu hình vòng thi, tiêu chí chấm và hạn nộp.",
      tone: "bg-primary-subtle text-primary",
    },
    "/organizer/units/new": {
      description: "Đăng ký đơn vị tổ chức mới hoặc quản lý thành viên Ban tổ chức.",
      tone: "bg-primary-subtle text-primary",
    },
    "/organizer/stats": {
      description: "Xem tổng quan đăng ký, bài nộp và tiến độ chấm của các cuộc thi.",
      tone: "bg-info-subtle text-info",
    },
  };

const DEFAULT_META = {
  description: "Mở công cụ làm việc trong không gian này.",
  tone: "bg-primary-subtle text-primary",
};

// Trang vào không gian chỉ liệt kê chức năng, không tải hồ sơ theo phạm vi.
export async function WorkspaceHome({ path }: { path: "/admin" | "/organizer" }) {
  const { current } = navigation(await getViewer(), path);
  if (current.home !== path) notFound();
  return (
    <section className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-6">
      <header className="flex flex-col gap-1 border-b border-border pb-4">
        <h1 className="text-2xl text-text">{current.label}</h1>
        <p className="max-w-prose text-muted">Chọn khu vực làm việc bạn cần xử lý.</p>
      </header>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {current.items
          .filter((item) => item.href !== path)
          .map((item) => {
            const meta = ITEM_META[item.href] ?? DEFAULT_META;
            return (
              <li key={item.href}>
                <Link
                  prefetch={false}
                  href={{ pathname: item.href }}
                  className="flex h-full min-h-touch items-start gap-3.5 rounded-lg border border-border bg-surface p-4 shadow-xs transition-[border-color,box-shadow] duration-(--duration-fast) hover:border-primary hover:shadow-sm"
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      "inline-flex size-10 shrink-0 items-center justify-center rounded-md",
                      meta.tone,
                    )}
                  >
                    <SymbolIcon name={item.icon} size={20} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="font-semibold text-text">{item.label}</span>
                    <span className="text-sm text-muted">{meta.description}</span>
                  </span>
                </Link>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
