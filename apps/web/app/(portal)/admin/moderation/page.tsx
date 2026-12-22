import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { parseModerationTab } from "@/components/admin/admin-moderation-model";
import { AdminModerationView } from "@/components/admin/admin-moderation-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Kiểm duyệt" };

interface AdminModerationPageProps {
  readonly searchParams: Promise<{ readonly tab?: string | string[] }>;
}

export default async function AdminModerationPage({ searchParams }: AdminModerationPageProps) {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }
  const { tab } = await searchParams;
  return <AdminModerationView initialTab={parseModerationTab(tab)} />;
}
