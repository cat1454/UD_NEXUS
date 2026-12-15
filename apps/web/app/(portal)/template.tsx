import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/app-shell";
import { getViewer } from "@/lib/shell/current";

// Dùng template để lấy lại quyền khi chuyển màn hình. Trang con chỉ cung cấp nội dung chính.
export default async function PortalTemplate({ children }: { children: ReactNode }) {
  return <AppShell viewer={await getViewer()}>{children}</AppShell>;
}
