import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { SignedInHomeView } from "@/components/home/signed-in-home-view";
import { getShellContext } from "@/lib/shell/current";
import { loadMyActiveTeams, type MyTeamSummaryItem } from "@/lib/teams/server-data";

export const metadata: Metadata = {
  title: "Trang chủ",
};

// Trang chủ sau đăng nhập (T-420): mở bằng logo/tên thương hiệu ở thanh trên.
// Khách chưa đăng nhập được chuyển sang đăng nhập rồi quay lại /home; tài khoản bị khóa bị chặn.
export default async function SignedInHomePage() {
  const context = await getShellContext();
  if (context === null) {
    redirect("/login?returnTo=/home");
  }
  if (context.viewer.suspended) {
    redirect("/login");
  }

  let initialTeams: MyTeamSummaryItem[] = [];
  let teamsLoadError = false;
  if (context.viewer.system === "STUDENT") {
    try {
      initialTeams = await loadMyActiveTeams(context.userId);
    } catch {
      teamsLoadError = true;
    }
  }

  return (
    <SignedInHomeView
      viewer={context.viewer}
      initialTeams={initialTeams}
      teamsLoadError={teamsLoadError}
    />
  );
}
