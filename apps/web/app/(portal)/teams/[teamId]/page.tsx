import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { TeamWorkspaceView } from "@/components/teams/team-workspace-view";
import { getShellContext } from "@/lib/shell/current";
import { loadStudentIdentityState } from "@/lib/teams/server-data";
import { isUuidString } from "@/lib/teams/view-models";

export const metadata: Metadata = {
  title: "Không gian đội thi · UD_NEXUS",
};

interface TeamWorkspacePageProps {
  readonly params: Promise<{ readonly teamId: string }>;
  readonly searchParams: Promise<{
    readonly created?: string | string[];
    readonly joined?: string | string[];
  }>;
}

export default async function TeamWorkspacePage({ params, searchParams }: TeamWorkspacePageProps) {
  const [context, resolvedParams, resolvedSearch] = await Promise.all([
    getShellContext(),
    params,
    searchParams,
  ]);
  if (context === null || context.viewer.suspended) {
    notFound();
  }
  if (!isUuidString(resolvedParams.teamId)) {
    notFound();
  }

  const identity = await loadStudentIdentityState(context.userId);
  const created = Array.isArray(resolvedSearch.created)
    ? resolvedSearch.created[0]
    : resolvedSearch.created;
  const joined = Array.isArray(resolvedSearch.joined)
    ? resolvedSearch.joined[0]
    : resolvedSearch.joined;
  const bannerNotice = created === "1" ? "created" : joined === "1" ? "joined" : null;

  return (
    <TeamWorkspaceView
      key={resolvedParams.teamId}
      teamId={resolvedParams.teamId}
      currentUserId={context.userId}
      initialIdentity={identity}
      serverNowIso={new Date().toISOString()}
      bannerNotice={bannerNotice}
    />
  );
}
