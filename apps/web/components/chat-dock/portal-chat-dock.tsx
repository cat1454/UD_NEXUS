"use client";
// Gắn khung trò chuyện nổi ở layout bền của (portal), không ở AppShell: AppShell nằm trong template nên
// dựng lại mỗi lần chuyển trang, kéo theo kết nối realtime của từng cuộc trò chuyện bị mở lại.
import { usePathname } from "next/navigation";

import { ChatDock } from "./chat-dock";

export function PortalChatDock({ enabled }: { readonly enabled: boolean }) {
  const path = usePathname();
  if (!enabled) return null;
  return <ChatDock path={path} />;
}
