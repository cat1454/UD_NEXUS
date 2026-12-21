import type { ReactNode } from "react";

import { PortalChatDock } from "@/components/chat-dock/portal-chat-dock";
import { getViewer } from "@/lib/shell/current";

// Layout giữ nguyên khi chuyển trang (khác template), nên khung trò chuyện nổi đặt ở đây để các cuộc
// đang mở không bị dựng lại. Đăng nhập, đăng xuất đều gọi router.refresh() nên quyền được đọc lại.
export default async function PortalLayout({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  const enabled = viewer !== null && !viewer.suspended && viewer.system === "STUDENT";
  return (
    <>
      {children}
      <PortalChatDock enabled={enabled} />
    </>
  );
}
