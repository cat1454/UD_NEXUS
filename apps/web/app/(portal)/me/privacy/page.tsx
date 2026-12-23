import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PrivacyRightsView } from "@/components/privacy/privacy-rights-view";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Quyền dữ liệu cá nhân" };

export default async function PrivacyRightsPage() {
  const context = await getShellContext();
  if (context === null) redirect("/login?returnTo=/me/privacy");
  if (context.viewer.suspended) redirect("/login");
  return <PrivacyRightsView />;
}
