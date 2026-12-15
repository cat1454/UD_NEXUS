import Link from "next/link";
import { notFound } from "next/navigation";

import { isKnownDestination, visibleDestination } from "@/components/shell/navigation";
import { getViewer } from "@/lib/shell/current";

// Mục trên điều hướng chưa có màn hình: báo "chưa mở" thay vì 404. Route tĩnh của task làm màn hình
// được ưu tiên hơn route này, nên không cần gỡ gì khi màn hình có. Đường dẫn lạ hoặc mục người xem
// không được thấy vẫn trả 404.
export default async function UnavailablePage({ params }: { params: Promise<{ slug: string[] }> }) {
  const path = `/${(await params).slug.join("/")}`;
  if (!isKnownDestination(path)) notFound();
  const destination = visibleDestination(await getViewer(), path);
  if (destination === undefined) notFound();
  return (
    <section>
      <h1 className="text-2xl">{destination.label}</h1>
      <p className="mt-3 text-muted">
        Chức năng này chưa mở. Bạn vẫn dùng được các mục khác trên thanh điều hướng.
      </p>
      <Link
        className="mt-4 inline-flex min-h-touch items-center font-medium text-primary underline"
        prefetch={false}
        href={{ pathname: "/" }}
      >
        Về trang chủ
      </Link>
    </section>
  );
}
