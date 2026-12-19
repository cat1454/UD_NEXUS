import type { Metadata } from "next";

import MissingContent from "@/components/shell/missing-content";
import { AppShell } from "@/components/shell/app-shell";
import { getViewer } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Không tìm thấy trang" };

export default async function NotFound() {
  return (
    <AppShell viewer={await getViewer()}>
      <MissingContent />
    </AppShell>
  );
}
