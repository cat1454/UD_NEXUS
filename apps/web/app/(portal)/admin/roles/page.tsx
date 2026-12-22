import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminSystemRolesView } from "@/components/admin/admin-system-roles-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Quyền hệ thống" };

export default async function AdminRolesPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }
  return <AdminSystemRolesView currentUserId={context.userId} />;
}
