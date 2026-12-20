import { notFound } from "next/navigation";

import { SavedChannel } from "@/components/drop/saved";
import { getShellContext } from "@/lib/shell/current";

export const metadata = { title: "Kết nối sau phiên (7 ngày)" };

export default async function Connections() {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();
  return <SavedChannel />;
}
