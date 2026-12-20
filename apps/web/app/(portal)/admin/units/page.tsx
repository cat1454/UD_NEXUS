import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminUnitsView } from "@/components/admin/admin-units-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = {
  title: "Thẩm định đơn vị và xác minh tài khoản",
};

export default async function AdminUnitsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }

  return <AdminUnitsView />;
}
