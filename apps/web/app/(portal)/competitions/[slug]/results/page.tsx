import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PublicResultsScreen } from "@/components/results/public-results-screen";

// Tiêu đề chung: không đưa tên đội hay kết quả vào metadata của trang công khai (QT10).
export const metadata: Metadata = { title: "Kết quả cuộc thi | UD_NEXUS" };

const SLUG = /^[a-z0-9][a-z0-9-]{0,99}$/;
const ID = /^[0-9a-f-]{8,64}$/i;

interface PageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// SC-03 (T-078). Dữ liệu lấy ở trình duyệt từ API-19 nên HTML không chứa kết quả và không có gì để
// bộ nhớ đệm dùng chung giữ lại trước thời điểm công bố.
export default async function PublicResultsPage({ params, searchParams }: PageProps) {
  const { slug } = await params;
  if (!SLUG.test(slug)) notFound();
  const query = await searchParams;
  const raw = typeof query.roundId === "string" ? query.roundId : query.roundId?.[0];
  return (
    <PublicResultsScreen
      slug={slug}
      roundId={raw !== undefined && ID.test(raw) ? raw : undefined}
    />
  );
}
