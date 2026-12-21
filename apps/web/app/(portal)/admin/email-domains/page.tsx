import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminEmailDomainsView } from "@/components/admin/admin-email-domains-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Tên miền email",
};

export default async function AdminEmailDomainsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }

  return <AdminEmailDomainsView />;
}
