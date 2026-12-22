import type { Metadata } from "next";

import { NotificationsView } from "@/components/notifications/notifications-view";
import { getViewer } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Thông báo · UD_NEXUS" };

export default async function NotificationsPage() {
  const viewer = await getViewer();
  // Khóa công khai đọc lúc chạy, nên đổi khóa không cần build lại. Worker giữ khóa riêng (T-085).
  const pushPublicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
  return (
    <NotificationsView isSuspended={viewer?.suspended ?? false} pushPublicKey={pushPublicKey} />
  );
}
