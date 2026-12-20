import type { Metadata } from "next";

import { InvitationAcceptView } from "@/components/invitations/invitation-accept-view";

export const metadata: Metadata = {
  title: "Nhận lời mời",
  robots: { index: false, follow: false },
};

interface InvitationPageProps {
  readonly params: Promise<{ readonly token: string }>;
}

// SC-41: Route dùng chung cho Giám khảo, Thành viên BTC (và Cố vấn khi backend mở rộng).
// Không ghi log token, không đặt token vào metadata hay URL ngoài.
export default async function InvitationPage({ params }: InvitationPageProps) {
  const { token } = await params;
  return <InvitationAcceptView token={token} />;
}
