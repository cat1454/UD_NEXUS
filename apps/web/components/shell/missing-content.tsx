import Link from "next/link";

import { actionStyles } from "@/components/ui/action-styles";

// Dùng cho mọi trang/nội dung không tồn tại (notFound()). Hai lối đi rõ ràng thay vì chỉ một liên kết.
export default function MissingContent() {
  return (
    <section className="mx-auto flex max-w-xl flex-col items-center py-6 text-center md:py-12">
      <p
        aria-hidden="true"
        className="font-mono text-6xl font-semibold tracking-tight text-primary md:text-7xl"
      >
        404
      </p>
      {/* Giữ đúng câu chung cho cả 403 lẫn 404 (05-thiet-ke-ui.md §5.1, QT10). */}
      <h1 className="mt-4 text-2xl md:text-3xl">Không tìm thấy nội dung</h1>
      <p className="mt-3 text-pretty text-muted">
        Đường dẫn có thể đã đổi, hoặc nội dung đã bị gỡ. Bạn thử một trong các lối đi dưới đây nhé.
      </p>
      <div className="mt-6 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <Link className={actionStyles("primary")} href="/" prefetch={false}>
          Về trang chủ
        </Link>
        <Link className={actionStyles("secondary")} href="/competitions" prefetch={false}>
          Xem các cuộc thi
        </Link>
      </div>
    </section>
  );
}
