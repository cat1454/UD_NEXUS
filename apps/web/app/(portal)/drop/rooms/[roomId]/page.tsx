import { notFound } from "next/navigation";
import { z } from "zod";

import { RoomWorkspace } from "@/components/drop/room-workspace";
import { getShellContext } from "@/lib/shell/current";

export const metadata = { title: "Phòng thảo luận" };

export default async function RoomPage({ params }: { params: Promise<{ roomId: string }> }) {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();
  const { roomId } = await params;
  if (!z.uuid().safeParse(roomId).success) notFound();
  return <RoomWorkspace key={roomId} roomId={roomId} />;
}
