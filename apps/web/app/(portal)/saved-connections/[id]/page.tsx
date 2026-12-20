import { notFound } from "next/navigation";
import { z } from "zod";

import { SavedChannel } from "@/components/drop/saved";
import { getShellContext } from "@/lib/shell/current";

export const metadata = { title: "Kênh kết nối ẩn danh 7 ngày" };

export default async function Channel({ params }: { params: Promise<{ id: string }> }) {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  return <SavedChannel key={id} id={id} />;
}
