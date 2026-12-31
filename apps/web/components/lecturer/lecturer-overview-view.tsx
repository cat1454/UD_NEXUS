// Tổng quan khu Giảng viên (SC-50, ADR-57): việc cần xử lý trước, rồi tới các không gian khác được mời.
import type { Route } from "next";
import Link from "next/link";

import { RECEIVED_INVITATIONS_PATH } from "@/components/login/login-logic";
import { navigation, type Destination, type Viewer } from "@/components/shell/navigation";
import { SymbolIcon } from "@/components/shell/symbol-icon";
import { Card, EmptyState, Icon } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { cx } from "@/components/ui/cx";
import { acceptedStudentsText, slotsLeft } from "@/lib/research/advisor-slots";
import type { LecturerOverview } from "@/lib/lecturer/overview";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

const PROJECTS_PATH = "/research/advisor";

const WORKSPACE_ACCENT: Record<string, string> = {
  "/admin": "bg-warning-subtle text-warning",
  "/organizer": "bg-primary-subtle text-primary",
  "/judge": "bg-info-subtle text-info",
  "/mentor": "bg-success-subtle text-success",
  "/research/unit": "bg-info-subtle text-info",
};

function workspaceIcon(root: string): Destination["icon"] {
  if (root === "/organizer") return "trophy";
  if (root === "/judge") return "feed";
  if (root === "/mentor") return "clock";
  if (root === "/research/unit") return "lab";
  return "grid";
}

export function LecturerOverviewView({
  viewer,
  overview,
}: {
  readonly viewer: Viewer;
  readonly overview: LecturerOverview;
}) {
  const { waitingProjects, waitingCount, slots, invitationCount } = overview;
  const left = slotsLeft(slots);
  const slotRatio =
    slots.max > 0 ? Math.min(100, Math.round((slots.advising / slots.max) * 100)) : 0;
  const otherWorkspaces = navigation(viewer, "/lecturer").choices.filter(
    (choice) => choice.root !== "/" && choice.root !== "/lecturer",
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-8">
      <header className="flex flex-col gap-1 border-b border-border pb-5">
        <h1 className="text-2xl text-text">Khu Giảng viên</h1>
        <p className="max-w-prose text-muted">
          {viewer.displayName ? `Xin chào, ${viewer.displayName}. ` : ""}
          Xác nhận hướng dẫn đề tài và mở các việc bạn được mời tham gia.
        </p>
      </header>

      <dl className="grid gap-3 sm:grid-cols-3">
        <div
          className={cx(
            "flex flex-col gap-1 rounded-lg border p-4 shadow-xs",
            waitingCount > 0
              ? "border-warning-strong/40 bg-warning-subtle"
              : "border-border bg-surface",
          )}
        >
          <dt className="flex items-center gap-2 text-sm font-medium text-muted">
            <Icon
              name="clock"
              className={cx("size-4 shrink-0", waitingCount > 0 ? "text-warning" : "text-muted")}
            />
            Chờ xác nhận
          </dt>
          <dd
            className={cx(
              "text-2xl font-semibold tabular-nums",
              waitingCount > 0 ? "text-warning" : "text-text",
            )}
          >
            {waitingCount}
          </dd>
        </div>

        <div className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-xs">
          <dt className="flex items-center gap-2 text-sm font-medium text-muted">
            <Icon name="check" className="size-4 shrink-0 text-primary" />
            Hạn mức hướng dẫn
          </dt>
          <dd className="flex flex-col gap-1.5">
            <span className="text-2xl font-semibold text-text tabular-nums">
              {slots.advising}/{slots.max}
            </span>
            <span
              aria-hidden="true"
              className="ui-bar-track block h-1.5 w-full overflow-hidden rounded-full bg-surface-sunken"
            >
              <span
                className={cx(
                  "ui-bar-fill block h-full rounded-full",
                  left === 0 ? "bg-warning-strong" : "bg-primary",
                )}
                style={{ width: `${slotRatio}%` }}
              />
            </span>
          </dd>
        </div>

        <div
          className={cx(
            "flex flex-col gap-1 rounded-lg border p-4 shadow-xs",
            invitationCount > 0
              ? "border-primary/30 bg-primary-subtle"
              : "border-border bg-surface",
          )}
        >
          <dt className="flex items-center gap-2 text-sm font-medium text-muted">
            <Icon
              name="inbox"
              className={cx("size-4 shrink-0", invitationCount > 0 ? "text-primary" : "text-muted")}
            />
            Lời mời
          </dt>
          <dd className="flex items-baseline justify-between gap-2">
            <span
              className={cx(
                "text-2xl font-semibold tabular-nums",
                invitationCount > 0 ? "text-primary" : "text-text",
              )}
            >
              {invitationCount}
            </span>
            {invitationCount > 0 && (
              <Link
                href={{ pathname: RECEIVED_INVITATIONS_PATH }}
                prefetch={false}
                className="inline-flex min-h-target items-center pointer-coarse:min-h-touch text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                Mở<span className="sr-only"> lời mời đã nhận</span>
              </Link>
            )}
          </dd>
        </div>
      </dl>

      <section aria-labelledby="lecturer-waiting" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="lecturer-waiting" className="text-xl font-semibold text-text">
            Đề tài chờ bạn xác nhận{waitingCount > 0 ? ` (${waitingCount})` : ""}
          </h2>
          <Link
            href={{ pathname: PROJECTS_PATH }}
            prefetch={false}
            className="inline-flex min-h-target items-center pointer-coarse:min-h-touch text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Xem đề tài hướng dẫn
          </Link>
        </div>
        <p className="text-muted">
          Bạn đang hướng dẫn {slots.advising}/{slots.max} đề tài.{" "}
          {left > 0
            ? `Bạn còn nhận được ${left} đề tài.`
            : "Bạn chưa nhận thêm được cho tới khi một đề tài hoàn thành."}
        </p>
        {slots.accepted > 0 && <p className="text-text">{acceptedStudentsText(slots)}</p>}
        {waitingProjects.length === 0 ? (
          <EmptyState
            headingLevel={3}
            title="Không có đề tài chờ xác nhận"
            description="Khi sinh viên chọn bạn làm người hướng dẫn và gửi thuyết minh, đề tài sẽ hiện ở đây."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {waitingProjects.map((project) => (
              <li key={project.id}>
                <Card
                  headingLevel={3}
                  title={project.title}
                  href={`/research/${project.id}` as Route}
                  className="border-l-4 border-l-warning-strong"
                  description={`Chủ nhiệm: ${project.leadName} · Cập nhật ${formatVietnamDateTime(project.updatedAt)}`}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="lecturer-invitations" className="flex flex-col gap-3">
        <h2 id="lecturer-invitations" className="text-xl font-semibold text-text">
          Lời mời
        </h2>
        <p className="text-muted">
          {invitationCount > 0
            ? `Bạn có ${invitationCount} lời mời đang chờ trả lời.`
            : "Bạn không có lời mời nào đang chờ. Lời mời làm giám khảo, cố vấn hoặc vào Ban tổ chức được gửi tới email tài khoản và email trường của bạn."}
        </p>
        {invitationCount > 0 && (
          <Link
            href={{ pathname: RECEIVED_INVITATIONS_PATH }}
            prefetch={false}
            className={`${actionStyles("primary", "sm")} self-start`}
          >
            Xem lời mời
          </Link>
        )}
      </section>

      {otherWorkspaces.length > 0 && (
        <section aria-labelledby="lecturer-workspaces" className="flex flex-col gap-3">
          <h2 id="lecturer-workspaces" className="text-xl font-semibold text-text">
            Không gian khác của bạn
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {otherWorkspaces.map((workspace) => (
              <li key={workspace.root}>
                <Link
                  href={{ pathname: workspace.home }}
                  prefetch={false}
                  className="flex min-h-touch items-center gap-3 rounded-lg border border-border bg-surface p-3.5 text-text shadow-xs transition-[border-color,box-shadow] duration-(--duration-fast) hover:border-primary hover:shadow-sm"
                >
                  <span
                    aria-hidden="true"
                    className={cx(
                      "inline-flex size-10 shrink-0 items-center justify-center rounded-md",
                      WORKSPACE_ACCENT[workspace.root] ?? "bg-primary-subtle text-primary",
                    )}
                  >
                    <SymbolIcon name={workspaceIcon(workspace.root)} size={20} />
                  </span>
                  <span className="font-semibold text-text">{workspace.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
