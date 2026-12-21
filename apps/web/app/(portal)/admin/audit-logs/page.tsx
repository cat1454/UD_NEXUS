import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { AdminAuditLogsView } from "@/components/admin/admin-audit-logs-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Nhật ký kiểm toán" };

export default async function AdminAuditLogsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }
  return <AdminAuditLogsView />;
}
