import Link from "next/link";
import { findAccessGrants } from "@ud-nexus/db";

import { WorkspaceHome } from "@/components/shell/workspace-home";
import { StatusBadge } from "@/components/ui";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

export default async function Page() {
  const context = await getShellContext();
  const unitIds =
    context !== null && !context.viewer.suspended && context.viewer.organizer
      ? (await findAccessGrants(getPrisma(), context.userId)).organizerUnits.map(
          (unit) => unit.organizerUnitId,
        )
      : [];

  const competitions =
    unitIds.length > 0
      ? await getPrisma().competition.findMany({
          where: { organizerUnitId: { in: unitIds } },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          take: 20,
          select: {
            id: true,
            title: true,
            status: true,
            organizerUnit: { select: { name: true } },
          },
        })
      : [];

  return (
    <div className="flex flex-col gap-8">
      <WorkspaceHome path="/organizer" />

      {competitions.length > 0 && (
        <section aria-labelledby="organizer-competitions-heading" className="flex flex-col gap-4">
          <h2 id="organizer-competitions-heading" className="text-xl font-semibold text-text">
            Cuộc thi của đơn vị — Xác minh sinh viên
          </h2>
          <ul className="grid gap-4 md:grid-cols-2">
            {competitions.map((competition) => (
              <li key={competition.id}>
                <Link
                  prefetch={false}
                  href={`/organizer/competitions/${competition.id}/teams`}
                  className="flex min-h-touch flex-col gap-2 rounded-lg border border-border bg-surface p-5 transition-colors hover:border-primary"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="font-medium text-text">{competition.title}</span>
                    <StatusBadge status={competition.status} />
                  </div>
                  <div className="flex items-center justify-between gap-2 text-sm text-muted">
                    <span>{competition.organizerUnit.name}</span>
                    <span className="font-medium text-primary">Xác minh sinh viên →</span>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
