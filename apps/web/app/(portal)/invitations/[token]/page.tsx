import type { Metadata } from "next";
import { InvitationAcceptView } from "@/components/invitations/invitation-accept-view";

export const metadata: Metadata = {
  title: "Nhận lời mời",
};

export default async function InvitationAcceptPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <InvitationAcceptView token={token} />;
}
