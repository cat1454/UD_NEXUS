import Link from "next/link";

import { OrganizerCompetitionBoard } from "@/components/organizer/organizer-competition-board";
import { WorkspaceHome } from "@/components/shell/workspace-home";
import { actionStyles } from "@/components/ui/action-styles";
import { getPrisma } from "@/lib/db";
import { managedCompetitionsWhere } from "@/lib/access/managed-competitions";
import {
  COMPETITION_APPEARANCE_SELECT,
  competitionAppearance,
} from "@/lib/competitions/appearance";
import { competitionBannerUrl } from "@/lib/competitions/banner-url";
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
  const where =
    context !== null && !context.viewer.suspended && context.viewer.organizer
      ? managedCompetitionsWhere(context.userId)
      : null;

  const total = where === null ? 0 : await prisma.competition.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / COMPETITIONS_PAGE_SIZE));
  const currentPage = Math.min(parsePageParam(query.page), totalPages);

  const competitions =
    where !== null && total > 0
      ? await prisma.competition.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "asc" }],
          skip: (currentPage - 1) * COMPETITIONS_PAGE_SIZE,
          take: COMPETITIONS_PAGE_SIZE,
          select: {
            id: true,
            title: true,
            status: true,
            slug: true,
            bannerFileKey: true,
            ...COMPETITION_APPEARANCE_SELECT,
            registrationDeadline: true,
            organizerUnit: { select: { name: true } },
            _count: { select: { teams: true, rounds: true } },
          },
        })
      : [];

  return (
    <div className="flex flex-col gap-8">
      <WorkspaceHome path="/organizer" />

      {total > 0 && (
        <section aria-labelledby="organizer-competitions-heading" className="flex flex-col gap-4">
          <h2 id="organizer-competitions-heading" className="text-xl font-semibold text-text">
            Cuộc thi bạn quản lý
          </h2>
          <OrganizerCompetitionBoard
            key={currentPage}
            items={competitions.map((competition) => ({
              id: competition.id,
              title: competition.title,
              slug: competition.slug,
              bannerUrl: competitionBannerUrl(competition.slug, competition.bannerFileKey),
              appearance: competitionAppearance(competition),
              status: competition.status,
              unitName: competition.organizerUnit.name,
              registrationDeadline: competition.registrationDeadline.toISOString(),
              teamCount: competition._count.teams,
              roundCount: competition._count.rounds,
            }))}
          />

          {totalPages > 1 && (
            <nav
              aria-label="Phân trang danh sách cuộc thi bạn quản lý"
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
