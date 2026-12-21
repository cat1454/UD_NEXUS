import { notFound } from "next/navigation";

import { ConnectionsHub } from "@/components/connections/connections-hub";
import { parseConnectionsTab } from "@/components/connections/connection-model";
import { getShellContext } from "@/lib/shell/current";

export const metadata = { title: "Kết nối" };

export default async function ConnectionsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const context = await getShellContext();
  if (!context || context.viewer.suspended || context.viewer.system !== "STUDENT") notFound();
  const { tab } = await searchParams;
  return <ConnectionsHub initialTab={parseConnectionsTab(typeof tab === "string" ? tab : null)} />;
}
