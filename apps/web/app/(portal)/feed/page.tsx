import { notFound } from "next/navigation";

import { FeedView } from "@/components/feed/feed-view";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams } from "@/lib/teams/server-data";

export const metadata = { title: "Bảng tin" };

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
