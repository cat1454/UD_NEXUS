import type { Metadata } from "next";

import { NotificationsView } from "@/components/notifications/notifications-view";
import { getViewer } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Thông báo · UD_NEXUS" };

export default async function NotificationsPage() {
  const viewer = await getViewer();
  return <NotificationsView isSuspended={viewer?.suspended ?? false} />;
}
