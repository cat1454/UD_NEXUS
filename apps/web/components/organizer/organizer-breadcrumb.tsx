// Đường dẫn đầu trang của các màn Ban tổ chức: bấm "Ban tổ chức" về tổng quan, bấm tên cuộc thi về trang quản trị.
import type { Route } from "next";
import Link from "next/link";

const LINK_CLASS =
  "inline-flex min-h-target items-center text-primary underline-offset-4 hover:text-primary-hover hover:underline [overflow-wrap:anywhere]";

export function OrganizerBreadcrumb({
  competition,
  current,
}: {
  readonly competition?: { readonly id: string; readonly title: string };
  readonly current: string;
}) {
  return (
    <nav aria-label="Đường dẫn trang" className="text-sm text-muted">
      <ol className="flex flex-wrap items-center gap-x-2">
        <li>
          <Link prefetch={false} href="/organizer" className={LINK_CLASS}>
            Ban tổ chức
          </Link>
        </li>
        {competition !== undefined && (
          <li className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true">/</span>
            <Link
              prefetch={false}
              href={`/organizer/competitions/${encodeURIComponent(competition.id)}` as Route}
              className={LINK_CLASS}
            >
              {competition.title}
            </Link>
          </li>
        )}
        <li aria-current="page" className="flex items-center gap-2">
          <span aria-hidden="true">/</span>
          {current}
        </li>
      </ol>
    </nav>
  );
}
