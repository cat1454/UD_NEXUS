import { notFound } from "next/navigation";

import { ConnectionsHub } from "@/components/connections/connections-hub";
import { getShellContext } from "@/lib/shell/current";

export const metadata = { title: "Kết nối Bảng tin" };

export default async function ConnectionsPage() {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();
  return <ConnectionsHub />;
}
