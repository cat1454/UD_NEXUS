import Link from "next/link";
import { findAccessGrants } from "@ud-nexus/db";

import { WorkspaceHome } from "@/components/shell/workspace-home";
import { StatusBadge } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { getPrisma } from "@/lib/db";
import { getShellContext } from "@/lib/shell/current";

const COMPETITIONS_PAGE_SIZE = 20;

function parsePageParam(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return 1;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [context, query] = await Promise.all([getShellContext(), searchParams]);
  const prisma = getPrisma();
  const unitIds =
    context !== null && !context.viewer.suspended && context.viewer.organizer
      ? (await findAccessGrants(prisma, context.userId)).organizerUnits.map(
          (unit) => unit.organizerUnitId,
        )
      : [];

  const total =
    unitIds.length > 0
      ? await prisma.competition.count({
          where: { organizerUnitId: { in: unitIds } },
        })
      : 0;
  const totalPages = Math.max(1, Math.ceil(total / COMPETITIONS_PAGE_SIZE));
  const currentPage = Math.min(parsePageParam(query.page), totalPages);

  const competitions =
    total > 0
      ? await prisma.competition.findMany({
          where: { organizerUnitId: { in: unitIds } },
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (currentPage - 1) * COMPETITIONS_PAGE_SIZE,
          take: COMPETITIONS_PAGE_SIZE,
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

      {total > 0 && (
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

          {totalPages > 1 && (
            <nav
              aria-label="Phân trang danh sách cuộc thi của đơn vị"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"
            >
              <p className="text-sm text-muted">
                Trang <span className="font-medium text-text tabular-nums">{currentPage}</span> /{" "}
                <span className="font-medium text-text tabular-nums">{totalPages}</span> ({total}{" "}
                cuộc thi)
              </p>
              <div className="flex items-center gap-2">
                {currentPage > 1 ? (
                  <Link
                    prefetch={false}
                    href={`/organizer?page=${currentPage - 1}`}
                    className={actionStyles("secondary", "sm")}
                  >
                    Trang trước
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    className={`${actionStyles("secondary", "sm")} pointer-events-none opacity-50`}
                  >
                    Trang trước
                  </span>
                )}
                {currentPage < totalPages ? (
                  <Link
                    prefetch={false}
                    href={`/organizer?page=${currentPage + 1}`}
                    className={actionStyles("secondary", "sm")}
                  >
                    Trang sau
                  </Link>
                ) : (
                  <span
                    aria-disabled="true"
                    className={`${actionStyles("secondary", "sm")} pointer-events-none opacity-50`}
                  >
                    Trang sau
                  </span>
                )}
              </div>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
