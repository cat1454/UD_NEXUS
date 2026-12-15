import type { Metadata } from "next";

import { PublishingScreen } from "@/components/results/publishing-screen";

export const metadata: Metadata = { title: "Công bố kết quả | UD_NEXUS" };

interface ResultsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// SC-29 (T-184). Quyền xem do API-101..104 quyết định (thành viên BTC của đơn vị, ngoài phạm vi thì 404),
// nên trang không đọc CSDL. API xếp hạng nhận `roundId`, nên vòng thi được truyền qua `?roundId=`.
export default async function ResultsPage({ searchParams }: ResultsPageProps) {
  const query = await searchParams;
  const raw = typeof query.roundId === "string" ? query.roundId : query.roundId?.[0];
  const roundId = raw !== undefined && /^[0-9a-f-]{8,64}$/i.test(raw) ? raw : null;
  return <PublishingScreen roundId={roundId} />;
}
