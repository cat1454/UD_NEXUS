import Link from "next/link";
import { notFound } from "next/navigation";

import {
  brandHomePath,
  isKnownDestination,
  visibleDestination,
} from "@/components/shell/navigation";
import { actionStyles } from "@/components/ui/action-styles";
import { getViewer } from "@/lib/shell/current";

// Mục trên điều hướng chưa có màn hình: báo "chưa mở" thay vì 404. Route tĩnh của task làm màn hình
// được ưu tiên hơn route này, nên không cần gỡ gì khi màn hình có. Đường dẫn lạ hoặc mục người xem
// không được thấy vẫn trả 404.
/** Một câu cho biết mục sắp mở sẽ làm gì, để người dùng biết nên quay lại khi nào. */
const PURPOSE: Readonly<Record<string, string>> = {
  "/drop":
    "Phiên ghép đội 20:00 giúp bạn kết nối với sinh viên khác để tìm đồng đội (cùng trường hoặc liên trường).",
  "/research": "Nghiên cứu sẽ là nơi đăng ký và theo dõi đề tài nghiên cứu khoa học sinh viên.",
  "/notifications": "Thông báo sẽ gom các cập nhật về đội, hạn nộp và kết quả của bạn.",
};

export default async function UnavailablePage({ params }: { params: Promise<{ slug: string[] }> }) {
  const path = `/${(await params).slug.join("/")}`;
  if (!isKnownDestination(path)) notFound();
  const viewer = await getViewer();
  const destination = visibleDestination(viewer, path);
  if (destination === undefined) notFound();
  const purpose = PURPOSE[path];
  return (
    <section className="mx-auto flex max-w-xl flex-col items-start gap-3 py-4 md:py-10">
      <span className="inline-flex items-center rounded-sm bg-surface-sunken px-2.5 py-0.5 text-sm font-medium text-muted">
        Sắp mở
      </span>
      <h1 className="text-2xl">{destination.label}</h1>
      {purpose !== undefined && <p className="text-pretty">{purpose}</p>}
      <p className="text-muted">
        Chức năng này chưa mở. Bạn vẫn dùng được các mục khác trên thanh điều hướng.
      </p>
      <div className="mt-2 flex flex-wrap gap-3">
        <Link
          className={actionStyles("primary")}
          prefetch={false}
          href={{ pathname: "/competitions" }}
        >
          Xem các cuộc thi
        </Link>
        <Link
          className={actionStyles("secondary")}
          prefetch={false}
          href={{ pathname: brandHomePath(viewer) }}
        >
          Về trang chủ
        </Link>
      </div>
    </section>
  );
}
