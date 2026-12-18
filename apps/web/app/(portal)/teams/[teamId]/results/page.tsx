import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TeamResultsScreen } from "@/components/results/team-results-screen";

// Dữ liệu riêng của đội: trang luôn render động (Cache-Control: no-store) và không đưa gì vào metadata.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Kết quả của đội | UD_NEXUS",
  robots: { index: false, follow: false },
};

const ID = /^[0-9a-f-]{8,64}$/i;

// SC-12 (T-078). Quyền do API-39 quyết định (thành viên đội); đội khác nhận 404 chung (QT10). Dữ liệu
// lấy ở trình duyệt nên không nằm trong HTML.
export default async function TeamResultsPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  if (!ID.test(teamId)) notFound();
  return <TeamResultsScreen teamId={teamId} />;
}
