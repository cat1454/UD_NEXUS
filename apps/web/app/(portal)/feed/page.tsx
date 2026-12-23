import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FeedView } from "@/components/feed/feed-view";
import { publicPageMetadata } from "@/lib/seo";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams } from "@/lib/teams/server-data";

export function generateMetadata(): Metadata {
  return publicPageMetadata({
    path: "/feed",
    title: "Bảng tin",
    description:
      "Ý tưởng sinh viên Đại học Đà Nẵng đang tìm người góp ý và người làm cùng. Đăng nhập để đọc đủ bài và gửi góp ý.",
  });
}

// Bảng tin ý tưởng (SC-04): khách đọc trích đoạn, sinh viên đọc đủ, đăng và góp ý. Vai trò khác không có
// mục này trên điều hướng nên trả 404 như các mục không được thấy.
export default async function FeedPage() {
  const context = await getShellContext();
  if (context && (context.viewer.suspended || context.viewer.system !== "STUDENT")) notFound();
  const teams = context ? await loadMyActiveTeams(context.userId) : [];
  return (
    <FeedView
      guest={context === null}
      teams={teams.map((team) => ({
        teamId: team.teamId,
        name: team.name,
        competitionTitle: team.competition.title,
      }))}
    />
  );
}
