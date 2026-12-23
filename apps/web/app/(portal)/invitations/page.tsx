import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ReceivedInvitationsView } from "@/components/invitations/received-invitations-view";
import { getPrisma } from "@/lib/db";
import { listReceivedInvitations } from "@/lib/invitations/received";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Lời mời của tôi" };

export default async function ReceivedInvitationsPage() {
  const context = await getShellContext();
  if (context === null) redirect("/login?returnTo=%2Finvitations");
  if (context.viewer.suspended) notFound();
  const now = new Date();
  const invitations = await listReceivedInvitations(getPrisma(), context.userId, now);
  return <ReceivedInvitationsView invitations={invitations} nowMs={now.getTime()} />;
}
