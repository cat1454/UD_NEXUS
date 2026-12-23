import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { GET as listFeedPosts } from "@/app/api/v1/feed/posts/route";
import {
  feedPostsUrl,
  parseFeedFilters,
  type FeedPage as FeedPageData,
  type FeedPostItem,
} from "@/components/feed/feed-model";
import { FeedView } from "@/components/feed/feed-view";
import { publicPageMetadata } from "@/lib/seo";
import { readInitialJson } from "@/lib/portal/initial-data";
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
export default async function FeedPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [context, params] = await Promise.all([getShellContext(), searchParams]);
  const filters = parseFeedFilters((name) => {
    const value = params[name];
    return typeof value === "string" ? value : "";
  });
  if (context && (context.viewer.suspended || context.viewer.system !== "STUDENT")) notFound();
  const [teams, posts] = await Promise.all([
    context ? loadMyActiveTeams(context.userId) : [],
    readInitialJson(listFeedPosts, feedPostsUrl({ page: 1, ...filters })),
  ]);
  return (
    <FeedView
      guest={context === null}
      initialPage={posts as FeedPageData<FeedPostItem> | undefined}
      initialNowMs={new Date().getTime()}
      teams={teams.map((team) => ({
        teamId: team.teamId,
        name: team.name,
        competitionTitle: team.competition.title,
      }))}
    />
  );
}
