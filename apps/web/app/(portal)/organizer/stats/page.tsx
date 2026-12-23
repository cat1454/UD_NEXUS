import { findAccessGrants } from "@ud-nexus/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CompetitionStats } from "@/components/statistics/competition-stats";
import { EmptyState } from "@/components/ui";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export const metadata: Metadata = { title: "Thống kê đơn vị" };

export default async function OrganizerStatsPage() {
  const context = await getShellContext();
  if (context === null || context.viewer.suspended || !context.viewer.organizer) notFound();
  const { organizerUnits } = await findAccessGrants(getPrisma(), context.userId);
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold text-text">Thống kê đơn vị</h1>
        <p className="text-muted">
          Số liệu các cuộc thi do đơn vị của bạn và các đơn vị trực thuộc tổ chức, giờ GMT+7.
        </p>
      </header>
      {organizerUnits.length === 0 ? (
        <EmptyState
          title="Bạn chưa thuộc đơn vị tổ chức nào"
          description="Thống kê này dành cho thành viên đơn vị. Chỉ số của từng cuộc thi bạn phụ trách nằm trong trang quản trị cuộc thi đó."
        />
      ) : (
        <CompetitionStats />
      )}
    </div>
  );
}
