import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { parseAdminUnitsTab } from "@/components/admin/admin-units-model";
import { AdminUnitsView } from "@/components/admin/admin-units-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Thẩm định",
};

interface AdminUnitsPageProps {
  readonly searchParams: Promise<{ readonly tab?: string | string[] }>;
}

export default async function AdminUnitsPage({ searchParams }: AdminUnitsPageProps) {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }
  const { tab } = await searchParams;

  return <AdminUnitsView initialTab={parseAdminUnitsTab(tab)} />;
}
