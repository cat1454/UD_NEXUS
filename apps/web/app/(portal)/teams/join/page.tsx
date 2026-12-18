import type { Metadata } from "next";

import { JoinTeamView } from "@/components/teams/join-team-view";
import { getShellContext } from "@/lib/shell/current";
import { loadStudentIdentityState } from "@/lib/teams/server-data";

export const metadata: Metadata = {
  title: "Gia nhập đội thi · UD_NEXUS",
};

interface JoinTeamPageProps {
  readonly searchParams: Promise<{ readonly token?: string | string[] }>;
}

export default async function JoinTeamPage({ searchParams }: JoinTeamPageProps) {
  const [context, resolvedSearch] = await Promise.all([getShellContext(), searchParams]);
  const rawToken = Array.isArray(resolvedSearch.token)
    ? resolvedSearch.token[0]
    : resolvedSearch.token;
  const inviteToken =
    typeof rawToken === "string" && rawToken.trim() !== "" ? rawToken.trim() : null;

  if (context === null) {
    return <JoinTeamView viewerRole="GUEST" initialIdentity={null} inviteToken={inviteToken} />;
  }
  if (context.viewer.suspended) {
    return <JoinTeamView viewerRole="SUSPENDED" initialIdentity={null} inviteToken={inviteToken} />;
  }
  if (context.viewer.system !== "STUDENT") {
    return (
      <JoinTeamView viewerRole="NON_STUDENT" initialIdentity={null} inviteToken={inviteToken} />
    );
  }

  const identity = await loadStudentIdentityState(context.userId);
  return (
    <JoinTeamView
      viewerRole={identity === null ? "GUEST" : "STUDENT"}
      initialIdentity={identity}
      inviteToken={inviteToken}
    />
  );
}
