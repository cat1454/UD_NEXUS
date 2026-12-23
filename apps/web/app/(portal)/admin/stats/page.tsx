import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionStats } from "@/components/statistics/competition-stats";
import { InterSchoolStats } from "@/components/statistics/inter-school-stats";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Thống kê" };

export default async function AdminStatsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || context.viewer.system !== "ADMIN") {
    notFound();
  }
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Thống kê</h1>
        <p className="text-muted">Số liệu toàn Đại học Đà Nẵng, giờ GMT+7.</p>
      </header>
      <CompetitionStats />
      <InterSchoolStats />
    </div>
  );
}
