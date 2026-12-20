import { notFound } from "next/navigation";
import { z } from "zod";

import { FeedConnectionChannel } from "@/components/connections/feed-connection-channel";
import { getShellContext } from "@/lib/shell/current";

export const metadata = { title: "Kênh trao đổi Bảng tin" };

export default async function FeedConnectionPage({ params }: { params: Promise<{ id: string }> }) {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <FeedConnectionChannel key={id} connectionId={id} />;
}
