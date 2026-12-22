import type { ReactNode } from "react";

import { PortalChatDock } from "@/components/chat-dock/portal-chat-dock";
import { Mascot } from "@/components/shell/mascot";
import { getViewer } from "@/lib/shell/current";

// Layout giữ nguyên khi chuyển trang (khác template), nên khung trò chuyện nổi và Mèo Nâu đặt ở đây
// để không bị dựng lại khi đổi route. Đăng nhập, đăng xuất đều gọi router.refresh() nên quyền được đọc lại.
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  const enabled = viewer !== null && !viewer.suspended && viewer.system === "STUDENT";
  return (
    <>
      {children}
      <PortalChatDock enabled={enabled} />
      <Mascot />
    </>
  );
}
