import type { Metadata } from "next";

import { PublishingScreen } from "@/components/results/publishing-screen";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Công bố kết quả | UD_NEXUS" };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ResultsPageProps {
  params: Promise<{ competitionId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

// SC-29 (T-184). Quyền xem do API-101..104 quyết định (thành viên BTC của đơn vị, ngoài phạm vi thì 404),
// nên trang chỉ đọc vai trò của người xem để ẩn nút công bố với Cộng tác viên. API xếp hạng nhận `roundId`, nên vòng thi được truyền qua `?roundId=`.
export default async function ResultsPage({ params, searchParams }: ResultsPageProps) {
  const [{ competitionId }, query] = await Promise.all([params, searchParams]);
  const raw = typeof query.roundId === "string" ? query.roundId : query.roundId?.[0];
  const roundId = raw !== undefined && /^[0-9a-f-]{8,64}$/i.test(raw) ? raw : null;
  return (
    <PublishingScreen
      competitionId={competitionId}
      roundId={roundId}
      canPublish={!(await isCollaboratorOf(competitionId))}
    />
  );
}

async function isCollaboratorOf(competitionId: string): Promise<boolean> {
  if (!UUID_PATTERN.test(competitionId)) return false;
  const context = await getShellContext();
  if (context === null) return false;
  const member = await getPrisma().organizerMember.findFirst({
    where: {
      userId: context.userId,
      revokedAt: null,
      organizerUnit: { competitions: { some: { id: competitionId } } },
    },
    select: { role: true },
  });
  return member?.role === "COLLABORATOR";
}
