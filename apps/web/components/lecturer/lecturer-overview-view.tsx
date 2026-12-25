// Tổng quan khu Giảng viên (SC-50, ADR-57): việc cần xử lý trước, rồi tới các không gian khác được mời.
import type { Route } from "next";
import Link from "next/link";

import { RECEIVED_INVITATIONS_PATH } from "@/components/login/login-logic";
import { navigation, type Viewer } from "@/components/shell/navigation";
import { Card, EmptyState } from "@/components/ui";
import { actionStyles } from "@/components/ui/action-styles";
import { acceptedStudentsText, slotsLeft } from "@/lib/research/advisor-slots";
import type { LecturerOverview } from "@/lib/lecturer/overview";
import { formatVietnamDateTime } from "@/lib/teams/view-models";

const PROJECTS_PATH = "/research/advisor";

export function LecturerOverviewView({
  viewer,
  overview,
}: {
  readonly viewer: Viewer;
  readonly overview: LecturerOverview;
}) {
  const { waitingProjects, waitingCount, slots, invitationCount } = overview;
  const left = slotsLeft(slots);
  const otherWorkspaces = navigation(viewer, "/lecturer").choices.filter(
    (choice) => choice.root !== "/" && choice.root !== "/lecturer",
  );

  return (
    <div className="mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-8">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl text-text">Khu Giảng viên</h1>
        <p className="max-w-prose text-muted">
          {viewer.displayName ? `Xin chào, ${viewer.displayName}. ` : ""}
          Xác nhận hướng dẫn đề tài và mở các việc bạn được mời tham gia.
        </p>
      </header>

      <section aria-labelledby="lecturer-waiting" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="lecturer-waiting" className="text-xl font-semibold text-text">
            Đề tài chờ bạn xác nhận{waitingCount > 0 ? ` (${waitingCount})` : ""}
          </h2>
          <Link
            href={{ pathname: PROJECTS_PATH }}
            prefetch={false}
            className="inline-flex min-h-target items-center text-sm font-medium text-primary underline-offset-4 hover:underline"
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
          <ul className="flex flex-wrap gap-2">
            {otherWorkspaces.map((workspace) => (
              <li key={workspace.root}>
                <Link
                  href={{ pathname: workspace.home }}
                  prefetch={false}
                  className={actionStyles("secondary", "sm")}
                >
                  {workspace.label}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
